// What a set of measured runs adds up to. No database, so it is tested directly.
import { emptyDrops, REQUESTED_COUNT, TARGET_COUNT, type PickDrops, type PickTally } from './tally.ts'
import type { RunTimings } from './timings.ts'

// `retried`: put back in the queue because the catalog was down.
export type RunOutcome = 'run' | 'unconfirmed' | 'retried' | 'failed'

export interface MeasuredRun {
  outcome: RunOutcome
  timings: RunTimings
  tally: PickTally | null
}

export interface Delivery {
  runs: number
  full: number
}

export interface MetricsSummary {
  finished: number
  unconfirmed: number
  retried: number
  failed: number
  // Of runs finished in one go: a resumed one skips the stages it already paid for.
  measured: number
  typicalMs: number | null
  // Nine in ten runs are faster.
  slowMs: number | null
  queuedMs: number | null
  // The middle time for each stage, over the runs that had it.
  stages: Map<string, number>
  rewroteProfile: number
  // Runs with a match to check, and how many of those needed no check.
  checkable: number
  skippedCheck: number
  matched: number
  doubtful: number
  rejected: number
  // Of runs that ask for a full list, so not lucky ones.
  delivered: Delivery
  deliveredNarrowed: Delivery
  deliveredOpen: Delivery
  // Full without an unconfirmed pick making up the number.
  fullConfirmed: number
  typicalDelivered: number | null
  neededUnmatched: number
  requested: number
  dropped: PickDrops
}

function percentile(values: number[], share: number): number | null {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? null
}

// A lucky run trims everything past its one pick, which an ordinary run only does
// at a full list, so an unmarked tally still gives itself away unless its one pick
// was the only survivor.
function wasLucky(tally: PickTally): boolean {
  return tally.lucky ?? (tally.kept === 1 && tally.surplus > 0)
}

// More picks are asked for when a filter will drop some.
function wasNarrowed(tally: PickTally): boolean {
  return tally.narrowed ?? tally.requested > REQUESTED_COUNT
}

function summarizeDelivery(runs: MeasuredRun[]) {
  const lists = runs.flatMap(({ outcome, tally }) => {
    if (!tally || wasLucky(tally)) return []
    // A failed run showed nobody anything, whatever it had picked by then.
    const ran = outcome === 'run'
    const confirmed = ran ? tally.kept : 0
    const unmatched = ran ? (tally.shownUnmatched ?? 0) : 0
    return [{ tally, confirmed, unmatched, shown: confirmed + unmatched, narrowed: wasNarrowed(tally) }]
  })
  const delivery = (from: typeof lists): Delivery => ({
    runs: from.length,
    full: from.filter(({ shown }) => shown >= TARGET_COUNT).length,
  })
  const dropped = emptyDrops()
  for (const { tally } of lists) {
    for (const key of Object.keys(dropped) as (keyof PickDrops)[]) dropped[key] += tally.dropped[key] ?? 0
  }

  return {
    delivered: delivery(lists),
    deliveredNarrowed: delivery(lists.filter(({ narrowed }) => narrowed)),
    deliveredOpen: delivery(lists.filter(({ narrowed }) => !narrowed)),
    fullConfirmed: lists.filter(({ confirmed }) => confirmed >= TARGET_COUNT).length,
    typicalDelivered: percentile(
      lists.map(({ shown }) => shown),
      0.5,
    ),
    neededUnmatched: lists.filter(({ unmatched }) => unmatched > 0).length,
    requested: lists.reduce((sum, { tally }) => sum + tally.requested, 0),
    dropped,
  }
}

export function summarizeMetrics(runs: MeasuredRun[]): MetricsSummary {
  const count = (outcome: RunOutcome) => runs.filter((run) => run.outcome === outcome).length
  const clean = runs
    .filter(({ outcome, timings }) => outcome === 'run' && timings.attempt === 1)
    .map(({ timings }) => timings)

  const byStage = new Map<string, number[]>()
  for (const { phases } of clean) {
    for (const { name, ms } of phases) byStage.set(name, [...(byStage.get(name) ?? []), ms])
  }

  const checks = runs.flatMap(({ tally }) => {
    if (!tally) return []
    const matched = tally.kept + tally.surplus + tally.dropped.unverified
    // A tally without the count is from when every match was checked.
    return matched > 0
      ? [{ matched, doubtful: tally.doubtful ?? matched, rejected: tally.dropped.unverified }]
      : []
  })
  const total = (key: 'matched' | 'doubtful' | 'rejected') => checks.reduce((sum, run) => sum + run[key], 0)

  return {
    finished: count('run'),
    unconfirmed: count('unconfirmed'),
    retried: count('retried'),
    failed: count('failed'),
    measured: clean.length,
    typicalMs: percentile(
      clean.map(({ totalMs }) => totalMs),
      0.5,
    ),
    slowMs: percentile(
      clean.map(({ totalMs }) => totalMs),
      0.9,
    ),
    queuedMs: percentile(
      clean.flatMap(({ queuedMs }) => (queuedMs == null ? [] : [queuedMs])),
      0.5,
    ),
    stages: new Map([...byStage].map(([name, times]) => [name, percentile(times, 0.5)!])),
    rewroteProfile: clean.filter(({ phases }) =>
      phases.some(({ steps }) => steps.some(({ name }) => name === 'profile.model')),
    ).length,
    checkable: checks.length,
    skippedCheck: checks.filter(({ doubtful }) => doubtful === 0).length,
    matched: total('matched'),
    doubtful: total('doubtful'),
    rejected: total('rejected'),
    ...summarizeDelivery(runs),
  }
}
