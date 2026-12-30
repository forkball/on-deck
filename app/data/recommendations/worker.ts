import { db } from '../db.ts'
import {
  CLAIM_STALE_MS,
  claimJobs,
  completeJob,
  failJob,
  MAX_ATTEMPTS,
  requeueJob,
  requeueStaleJobs,
  saveCheckpoint,
  saveJobTimings,
  setEnqueueListener,
  setPhase,
  touchJobClaim,
  type ClaimedJob,
  type GenerationPhase,
} from './jobs.ts'
import { CatalogUnavailableError, GenerationError } from './errors.ts'
import { generateRecommendations, type GenerationCheckpoint } from './generate.ts'
import { CIRCUIT_COOLDOWN_MS } from '../catalog/googleBooks.ts'
import type { MediaType } from '../mediaItems.ts'
import { rankList } from '../rankings/rank.ts'
import type { RecommendationFilters } from './picks.ts'
import { recordRunMetrics } from './metrics.ts'
import type { RunOutcome } from './metricsSummary.ts'
import { saveRunTimings } from './runs.ts'
import { saveUnconfirmedRun } from './unconfirmed.ts'
import type { PickTally } from './tally.ts'
import { startTimings, summarizeTimings, type RunTimings } from './timings.ts'
import { logger, withLogContext } from '../../log.ts'

const log = logger('generation')

// Drains the recommendation queue through a fixed number of slots. Every
// in-flight run holds a user's whole log in memory on a 512MB machine and fans
// out into model and catalog calls with their own ceilings — and those ceilings
// belong to other services, so more workers past a point makes things worse.
const DEFAULT_SLOTS = 2

const IDLE_POLL_MS = 2000

// A retry any sooner than the circuit's cooldown is refused by the same open circuit.
const CATALOG_RETRY_DELAY_MS = CIRCUIT_COOLDOWN_MS

// Derived rather than picked, so lowering the staleness window can't quietly
// leave the heartbeat too slow to keep up with it. Several beats per window,
// since a claim only needs one of them to have landed.
const HEARTBEAT_MS = Math.floor(CLAIM_STALE_MS / 6)

function slotCount(): number {
  const configured = Number(process.env.WORKER_SLOTS)
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_SLOTS
}

export interface GenerationWorker {
  stop: () => void
  tick: () => Promise<void>
  inFlight: () => number
}

export function startGenerationWorker(): GenerationWorker {
  const slots = slotCount()
  let running = 0
  let stopped = false
  let timer: NodeJS.Timeout | null = null

  function run(job: ClaimedJob): Promise<void> {
    return withLogContext({ job: job.id, user: job.userId }, () => runJob(job))
  }

  async function runJob(job: ClaimedJob): Promise<void> {
    running++
    const timings = startTimings({ queuedMs: job.queuedMs, attempt: job.attempt })
    let runId: number | null = null
    let ended: RunOutcome = 'failed'
    let tally: PickTally | null = null

    // On a timer rather than per stage. A single stage can outlast the
    // staleness window — the picks call runs for as long as the model spends on
    // it, and its budget scales with the size of the group — so stages alone
    // would let a live job be declared dead and handed to a second worker.
    // Beating keeps CLAIM_STALE_MS meaning what it says: no beat, no machine.
    const heartbeat = setInterval(() => {
      void touchJobClaim(db, job.id).catch(() => {})
    }, HEARTBEAT_MS)

    try {
      const { memberIds, mediaType, filters, sourceTypes, name, lucky, rankItemIds } = job.params
      const onPhase = (phase: GenerationPhase) => void setPhase(db, job.id, phase).catch(() => {})
      const onCheckpoint = (checkpoint: GenerationCheckpoint) =>
        void saveCheckpoint(db, job.id, checkpoint).catch(() => {})

      if (rankItemIds) {
        const rankingId = await timings.run(() =>
          rankList(db, {
            userId: job.userId,
            memberIds,
            itemIds: rankItemIds,
            charged: (job.checkpoint as GenerationCheckpoint).charged === true,
            onPhase,
            onCharged: () => onCheckpoint({ charged: true }),
          }),
        )
        await completeJob(db, job.id, { kind: 'ranking', rankingId })
        return
      }

      // Guessing at defaults would silently generate something nobody asked for.
      if (!Array.isArray(memberIds) || memberIds.length === 0 || !mediaType) {
        await failJob(db, job.id, "This run's settings couldn't be read. Try generating it again.")
        return
      }

      const outcome = await timings.run(() =>
        generateRecommendations(
          db,
          job.userId,
          memberIds,
          filters as RecommendationFilters,
          mediaType as MediaType,
          sourceTypes as MediaType[],
          name,
          onPhase,
          job.checkpoint as GenerationCheckpoint,
          onCheckpoint,
          {
            lucky: lucky === true,
            jobId: job.id,
            onTally: (counted) => {
              tally = counted
            },
          },
        ),
      )

      runId = outcome.kind === 'run' ? outcome.runId : null
      await completeJob(db, job.id, outcome)
      ended = outcome.kind
    } catch (error) {
      // The catalog went quiet, but the model already answered. Rather than losing
      // that answer to a retry someone has to ask for — and that costs another
      // profile and picks call — it is kept as an unconfirmed run: the picks, the
      // filters they were made under, and the line explaining what couldn't be
      // checked. Nothing is upserted into the catalog and nothing can be logged
      // from it, because nothing here has been confirmed to exist.
      // A catalog that won't answer is usually a catalog that won't answer *yet* —
      // Google Books' own circuit reopens after a minute. Resuming costs no model
      // calls, the checkpoint already holding the picks, so the attempts this job
      // has are worth spending before settling for titles nothing confirmed.
      if (error instanceof CatalogUnavailableError && job.attempt < MAX_ATTEMPTS) {
        await requeueJob(db, job.id, { delayMs: CATALOG_RETRY_DELAY_MS }).catch(() => {})
        ended = 'retried'
        return
      }

      // `keep` is empty when every pick was already logged: nothing worth a page,
      // and the catalog being down is still what the failure below says.
      if (error instanceof CatalogUnavailableError && error.keep?.length) {
        try {
          const unconfirmedRunId = await saveUnconfirmedRun(db, {
            userId: job.userId,
            mediaType: job.params.mediaType as MediaType,
            filters: job.params.filters,
            picks: error.keep,
            reason: error.message,
            lucky: job.params.lucky === true,
          })
          await completeJob(db, job.id, { kind: 'unconfirmed', unconfirmedRunId })
          ended = 'unconfirmed'
          return
        } catch (saveError) {
          // Falls through to the ordinary failure below: someone waiting on a run
          // that couldn't be salvaged should be told the catalog is down, not that
          // saving what it couldn't confirm also failed.
          log.error('could not keep unconfirmed picks', saveError)
        }
      }

      // An actual error, so retrying would reproduce it. Interrupted jobs never
      // reach here — their machine died — and the staleness sweep recovers them.
      //
      // Logged whatever it is: this is the only place the detail of a failed run
      // is kept, since it doesn't travel to the page.
      log.error('run failed', error)

      // Only a message written for the person reaches them; everything else gets
      // the generic line. See errors.ts — silence is the safe default, so a new
      // throw downstream inherits it without knowing this exists.
      await failJob(
        db,
        job.id,
        error instanceof GenerationError ? error.message : 'Generating failed. Try again.',
      ).catch(() => {})
    } finally {
      clearInterval(heartbeat)
      running--
      // After the job is already marked done: a person waiting on the poll
      // shouldn't wait on bookkeeping, and a failed write here would otherwise
      // turn a finished run into a failed one.
      const measured = timings.finish()
      await recordTimings(job, runId, measured).catch(() => {})
      // The metrics are of recommendation runs, whose stages a ranking doesn't have.
      if (!job.params.rankItemIds) {
        await recordRunMetrics(db, {
          mediaType: job.params.mediaType as MediaType,
          memberCount: job.params.memberIds?.length ?? 1,
          outcome: ended,
          timings: measured,
          tally,
        }).catch((error: unknown) => log.warn('run metrics could not be saved', error))
      }
      // A slot just freed: take the next queued job now, not at the next poll.
      void wake()
    }
  }

  async function recordTimings(job: ClaimedJob, runId: number | null, measured: RunTimings): Promise<void> {
    log.info(`run=${runId ?? 'none'} ${summarizeTimings(measured)}`)
    await saveJobTimings(db, job.id, measured)
    if (runId != null) await saveRunTimings(db, runId, measured)
  }

  async function tick(): Promise<void> {
    if (stopped) return

    try {
      await requeueStaleJobs()
      const jobs = await claimJobs(db, slots - running)
      for (const job of jobs) void run(job)
    } catch {}
  }

  // One tick at a time. Each claims up to the slots free when it starts, so two
  // overlapping would each see the same free slots and claim twice as many jobs
  // as there are. A wake that arrives mid-tick runs once that tick is done.
  let ticking: Promise<void> | null = null
  let wokenWhileTicking = false

  function wake(): Promise<void> {
    if (stopped) return Promise.resolve()
    if (ticking) {
      wokenWhileTicking = true
      return ticking
    }
    ticking = tick().finally(() => {
      ticking = null
      if (wokenWhileTicking) {
        wokenWhileTicking = false
        void wake()
      }
    })
    return ticking
  }

  function schedule(): void {
    timer = setTimeout(() => {
      void wake().then(() => {
        if (!stopped) schedule()
      })
    }, IDLE_POLL_MS)
  }

  setEnqueueListener(() => void wake())
  schedule()

  return {
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      // Fly's shutdown grace is far shorter than a run, so in-flight work is
      // left to the staleness sweep to resume elsewhere from its checkpoint.
    },
    tick,
    inFlight: () => running,
  }
}
