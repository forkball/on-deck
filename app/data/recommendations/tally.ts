import { logger } from '../../log.ts'

const log = logger('generation')

// How many picks a run shows. Exported so the page can say it too, rather than
// restating the number in copy that would then drift from it.
export const TARGET_COUNT = 8

// Enough over TARGET_COUNT to survive the gates dropping some, and no more: a
// longer list spends the run's thinking on a tail that is never shown.
export const REQUESTED_COUNT = 12

export interface PickDrops {
  unfound: number
  alreadyLogged: number
  duplicate: number
  sameSeries: number
  titleMismatch: number
  filtered: number
  genre: number
  length: number
  unverified: number
}

export interface PickTally {
  requested: number
  kept: number
  // Trimmed by the target count, not dropped by a gate — kept apart so a healthy
  // run doesn't read as bleeding picks.
  surplus: number
  dropped: PickDrops
  // Matches that weren't certain, so were checked — see verification.ts.
  doubtful?: number
  // Of the unfound and title-mismatched drops, how many the run shows anyway as
  // the model's own answer — see unmatched.ts. Already counted in `dropped`, so
  // it plays no part in the accounting below.
  shownUnmatched?: number
  // Both absent on a tally from before they were kept.
  lucky?: boolean
  narrowed?: boolean
}

export function emptyDrops(): PickDrops {
  return {
    unfound: 0,
    alreadyLogged: 0,
    duplicate: 0,
    sameSeries: 0,
    titleMismatch: 0,
    filtered: 0,
    genre: 0,
    length: 0,
    unverified: 0,
  }
}

export function totalDropped(drops: PickDrops): number {
  return Object.values(drops).reduce((sum, count) => sum + count, 0)
}

// Every pick must land in exactly one bucket; anything else means a gate is
// going uncounted, so the line says so rather than appearing to balance.
export function unaccountedFor(tally: PickTally): number {
  return tally.requested - tally.kept - tally.surplus - totalDropped(tally.dropped)
}

export function logPickTally(tally: PickTally): void {
  log.info(summarizePickTally(tally))
}

const DROP_LABELS: Record<keyof PickDrops, string> = {
  unfound: 'unfound',
  alreadyLogged: 'already-logged',
  duplicate: 'duplicate',
  sameSeries: 'same-series',
  titleMismatch: 'title-mismatch',
  filtered: 'filtered',
  genre: 'genre',
  length: 'length',
  unverified: 'unverified',
}

// Shaped like the timings line so both can be pulled from the log together.
export function summarizePickTally(tally: PickTally): string {
  const parts = [`picks ${tally.requested} → kept ${tally.kept}`]
  if (tally.surplus > 0) parts.push(`surplus ${tally.surplus}`)

  for (const [key, label] of Object.entries(DROP_LABELS) as [keyof PickDrops, string][]) {
    const count = tally.dropped[key]
    if (count > 0) parts.push(`${label} ${count}`)
  }

  if (tally.doubtful != null) parts.push(`doubtful ${tally.doubtful}`)
  if (tally.shownUnmatched) parts.push(`shown-unmatched ${tally.shownUnmatched}`)

  const unaccounted = unaccountedFor(tally)
  if (unaccounted !== 0) parts.push(`UNACCOUNTED ${unaccounted}`)

  return parts.join(' · ')
}
