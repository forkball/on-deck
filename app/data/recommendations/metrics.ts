import { eq, lt } from 'remix/data-table'

import type { Db } from '../db.ts'
import type { MediaType } from '../mediaItems.ts'
import { runMetrics } from '../schema.ts'
import { summarizeMetrics, type MeasuredRun, type MetricsSummary, type RunOutcome } from './metricsSummary.ts'
import type { PickTally } from './tally.ts'
import type { RunTimings } from './timings.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const KEPT_DAYS = 90

export const RECENT_DAYS = 7
export const EARLIER_DAYS = 30

export async function recordRunMetrics(
  db: Db,
  run: {
    mediaType: MediaType
    memberCount: number
    outcome: RunOutcome
    timings: RunTimings
    tally: PickTally | null
  },
): Promise<void> {
  const now = Date.now()
  await db.create(runMetrics, {
    created_at: now,
    media_type: run.mediaType,
    member_count: run.memberCount,
    outcome: run.outcome,
    timings: JSON.stringify(run.timings),
    tally: run.tally ? JSON.stringify(run.tally) : undefined,
  })
  await db.deleteMany(runMetrics, { where: lt('created_at', now - KEPT_DAYS * DAY_MS) })
}

// The last week beside the month before it, so a change shows as a difference.
export async function loadRunMetrics(
  db: Db,
  // Every medium together when not given.
  mediaType?: MediaType | null,
  now = Date.now(),
): Promise<{ recent: MetricsSummary; earlier: MetricsSummary }> {
  const recentFrom = now - RECENT_DAYS * DAY_MS
  const earlierFrom = recentFrom - EARLIER_DAYS * DAY_MS
  const rows = await db.findMany(runMetrics, {
    where: mediaType ? eq('media_type', mediaType) : undefined,
    orderBy: ['created_at', 'desc'],
  })

  const between = (from: number, to: number): MeasuredRun[] =>
    rows
      .filter((row) => Number(row.created_at) >= from && Number(row.created_at) < to)
      .map((row) => ({
        outcome: row.outcome as RunOutcome,
        timings: JSON.parse(row.timings) as RunTimings,
        tally: row.tally ? (JSON.parse(row.tally) as PickTally) : null,
      }))

  return {
    recent: summarizeMetrics(between(recentFrom, Infinity)),
    earlier: summarizeMetrics(between(earlierFrom, recentFrom)),
  }
}
