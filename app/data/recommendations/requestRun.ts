import type { Db } from '../db.ts'
import { syncLetterboxdBeforeReading } from '../imports/letterboxdSync.ts'
import type { MediaType } from '../mediaItems.ts'
import type { User } from '../schema.ts'
import { getDailyRunAllowance, runCostFor, timeUntil } from './dailyLimit.ts'
import { enqueueJob } from './jobs.ts'
import { describeMissingLogs, findMembersMissingSourceLogs } from './missingLogs.ts'
import type { RecommendationFilters } from './picks.ts'
import { findUnusedDuplicateRun, type UnusedDuplicateRun } from './runs.ts'

// Every check between asking for a run and queueing it, for the site's form and
// the chat bots alike, so no way of asking gets around the daily limit.

export interface RunRequest {
  // The asker first. Whoever calls this has already checked they may be included.
  memberIds: number[]
  mediaType: MediaType
  filters: RecommendationFilters
  // Empty means the taste for the medium being recommended.
  sourceTypes: MediaType[]
  name?: string
  // Run it even though the last one like it hasn't been used.
  force?: boolean
}

export type RunRequestResult =
  | { kind: 'queued'; jobId: string }
  | { kind: 'missing_logs' | 'limit'; message: string }
  | { kind: 'duplicate'; run: UnusedDuplicateRun }
  | { kind: 'active_job'; message: string; activeJobId: string | null }

export const RUN_IN_PROGRESS_ERROR =
  'You already have a run in progress — give that one a moment to finish first.'

export async function requestRun(db: Db, user: User, request: RunRequest): Promise<RunRequestResult> {
  const { memberIds, mediaType, filters, sourceTypes, name, force } = request

  // Ahead of everything that reads the log, including the gate below: a run
  // built on a week-stale diary recommends films already watched, and
  // someone whose movies live entirely on Letterboxd would otherwise be
  // turned away for having nothing logged. Bounded, so a slow feed delays
  // the run rather than failing it — and it is a no-op for the vast
  // majority of runs, which are inside the fetch cooldown.
  await syncLetterboxdBeforeReading(db, user)

  const profileTypes = sourceTypes.length > 0 ? sourceTypes : [mediaType]
  const missing = await findMembersMissingSourceLogs(db, memberIds, profileTypes)
  if (missing.length > 0) {
    return {
      kind: 'missing_logs',
      message:
        `Can't generate this run — ${describeMissingLogs(missing, user.id)}. Everyone included needs something ` +
        `logged for each taste you're basing picks on.`,
    }
  }

  const allowance = await getDailyRunAllowance(db, user)
  const runCost = runCostFor(memberIds.length)
  if (!allowance.unlimited && allowance.remaining < runCost) {
    const wait =
      allowance.resetsAt == null ? '' : ` The next one frees up in about ${timeUntil(allowance.resetsAt)}.`
    return {
      kind: 'limit',
      message:
        allowance.remaining === 0
          ? `You've used all ${allowance.limit} of your recommendation runs for today.${wait}`
          : `A run for ${memberIds.length} people costs ${runCost} of your ${allowance.limit} daily runs, ` +
            `and you have ${allowance.remaining} left. Try again with fewer people, or later.${wait}`,
    }
  }

  if (!force) {
    const run = await findUnusedDuplicateRun(db, user.id, memberIds, mediaType, filters, sourceTypes)
    if (run) return { kind: 'duplicate', run }
  }

  // No pre-check: the insert refuses a second active run for this user, so
  // two requests arriving together can't both get through.
  const enqueued = await enqueueJob(db, user.id, {
    memberIds,
    mediaType,
    filters: filters as Record<string, unknown>,
    sourceTypes,
    name,
  })
  if (!enqueued.ok) {
    return { kind: 'active_job', message: RUN_IN_PROGRESS_ERROR, activeJobId: enqueued.activeJobId }
  }
  return { kind: 'queued', jobId: enqueued.jobId }
}
