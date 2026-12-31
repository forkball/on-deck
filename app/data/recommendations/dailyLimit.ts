import { and, eq, gte, lt } from 'remix/data-table'

import type { Db } from '../db.ts'
import {
  luckyDrawUsage,
  profileRebuildUsage,
  recommendationRunUsage,
  tasteVerdictUsage,
  type User,
} from '../schema.ts'

export const RUNS_PER_DAY = 3

// Never more than a day's allowance, or a large enough group could never run.
export function runCostFor(memberCount: number): number {
  return Math.min(RUNS_PER_DAY, Math.max(1, Math.ceil(memberCount / 2)))
}

export const LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000

export interface DailyRunsUsed {
  unlimited: false
  limit: number
  used: number
  remaining: number
  resetsAt: number | null
}

export type DailyRunAllowance = { unlimited: true } | DailyRunsUsed

// Every daily cap is rows in a table of this shape: one per thing spent, swept
// once it falls out of the window.
type UsageTable =
  | typeof luckyDrawUsage
  | typeof recommendationRunUsage
  | typeof profileRebuildUsage
  | typeof tasteVerdictUsage

async function allowanceFrom(
  db: Db,
  usage: UsageTable,
  user: User,
  limit: number,
): Promise<DailyRunAllowance> {
  if (user.is_admin) return { unlimited: true }

  const rows = await db.findMany(usage, {
    where: and(eq('user_id', user.id), gte('created_at', Date.now() - LIMIT_WINDOW_MS)),
    orderBy: ['created_at', 'asc'],
  })

  return {
    unlimited: false,
    limit,
    used: rows.length,
    remaining: Math.max(0, limit - rows.length),
    resetsAt: rows.length > 0 ? Number(rows[0].created_at) + LIMIT_WINDOW_MS : null,
  }
}

// `cost` is booked as that many rows rather than a quantity on one: the
// allowance, the sweep and the resetsAt timestamp all count rows.
async function recordUsage(db: Db, usage: UsageTable, userId: number, cost = 1): Promise<void> {
  const now = Date.now()
  for (let i = 0; i < cost; i++) {
    await db.create(usage, { user_id: userId, created_at: now })
  }

  await db.deleteMany(usage, {
    where: and(eq('user_id', userId), lt('created_at', now - LIMIT_WINDOW_MS)),
  })
}

export function getDailyRunAllowance(db: Db, user: User): Promise<DailyRunAllowance> {
  return allowanceFrom(db, recommendationRunUsage, user, RUNS_PER_DAY)
}

// Why a run for this many people can't be had today, or null when it can.
export async function refuseForDailyRuns(db: Db, user: User, memberCount: number): Promise<string | null> {
  const allowance = await getDailyRunAllowance(db, user)
  const cost = runCostFor(memberCount)
  if (allowance.unlimited || allowance.remaining >= cost) return null

  const wait =
    allowance.resetsAt == null ? '' : ` The next one frees up in about ${timeUntil(allowance.resetsAt)}.`
  return allowance.remaining === 0
    ? `You've used all ${allowance.limit} of your recommendation runs for today.${wait}`
    : `A run for ${memberCount} people costs ${cost} of your ${allowance.limit} daily runs, ` +
        `and you have ${allowance.remaining} left. Try again with fewer people, or later.${wait}`
}

// Charged when the model is asked rather than on enqueue, so a run that never
// got that far costs nothing. That is only safe because a user can have at most
// one run in flight — see the partial unique index on recommendation_jobs — so
// at most one uncounted run exists at a time and the check before enqueueing
// sees it.
export function recordRunAgainstDailyLimit(db: Db, userId: number, cost = 1): Promise<void> {
  return recordUsage(db, recommendationRunUsage, userId, cost)
}

const LUCKY_DRAWS_PER_DAY = 1

export function getLuckyDrawAllowance(db: Db, user: User): Promise<DailyRunAllowance> {
  return allowanceFrom(db, luckyDrawUsage, user, LUCKY_DRAWS_PER_DAY)
}

export function recordLuckyDraw(db: Db, userId: number): Promise<void> {
  return recordUsage(db, luckyDrawUsage, userId)
}

export const PROFILE_REBUILDS_PER_DAY = 5

export function getProfileRebuildAllowance(db: Db, user: User): Promise<DailyRunAllowance> {
  return allowanceFrom(db, profileRebuildUsage, user, PROFILE_REBUILDS_PER_DAY)
}

export function recordProfileRebuild(db: Db, userId: number): Promise<void> {
  return recordUsage(db, profileRebuildUsage, userId)
}

// Higher than a run's: one is a single short call, and it is asked while
// browsing, a title at a time.
const TASTE_VERDICTS_PER_DAY = 5

export function getTasteVerdictAllowance(db: Db, user: User): Promise<DailyRunAllowance> {
  return allowanceFrom(db, tasteVerdictUsage, user, TASTE_VERDICTS_PER_DAY)
}

export function recordTasteVerdict(db: Db, userId: number): Promise<void> {
  return recordUsage(db, tasteVerdictUsage, userId)
}

// When the allowance is spent, how many it allows and how long until the next
// one frees up, for the refusal to say; null while any are left.
export function spentAllowance(allowance: DailyRunAllowance): { limit: number; wait: string } | null {
  if (allowance.unlimited || allowance.remaining > 0) return null
  return { limit: allowance.limit, wait: allowance.resetsAt ? timeUntil(allowance.resetsAt) : 'a while' }
}

// Relative: the server's clock is UTC, so an absolute time would be wrong for
// nearly everyone reading it.
export function timeUntil(timestamp: number, now: number = Date.now()): string {
  const minutes = Math.max(1, Math.ceil((timestamp - now) / 60_000))
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`

  const hours = Math.ceil(minutes / 60)
  return `${hours} hour${hours === 1 ? '' : 's'}`
}
