import { pool, type Db } from '../db.ts'
import { listUserMediaLog, type MediaType } from '../mediaItems.ts'
import { GenerationError } from '../recommendations/errors.ts'
import { profileSettingsFor } from '../recommendations/tasteProfile.ts'
import { profileComparisons, type ProfileComparison, type User } from '../schema.ts'
import { displayLabel } from '../users.ts'
import { logger, withLogContext } from '../../log.ts'
import { compareProfiles, type ComparisonResult } from './compare.ts'
import { needsDetails, withDetails } from './details.ts'
import { VOCABULARY_VERSION } from './vocabulary.ts'

const log = logger('comparison')

// Runs in the process that took the request rather than through a queue, so a
// deploy ends it. A missed heartbeat is how the row finds out.
const HEARTBEAT_MS = 20_000
const STALE_MS = 3 * 60_000

export const BETTER_CHOICES = ['A', 'B', 'same'] as const
export type BetterChoice = (typeof BETTER_CHOICES)[number]

export interface ComparisonAnswers {
  // One per round.
  better: BetterChoice[]
  // Picks ticked, as `round:list:index`.
  wanted: string[]
}

async function failStale(userId: number): Promise<void> {
  await pool.query(
    `update profile_comparisons
        set status = 'failed', error = 'It was interrupted partway. Start again: finished tags are kept.'
      where user_id = $1 and status = 'running' and updated_at < $2`,
    [userId, Date.now() - STALE_MS],
  )
}

export async function listComparisons(db: Db, userId: number): Promise<ProfileComparison[]> {
  await failStale(userId)
  return db.findMany(profileComparisons, { where: { user_id: userId }, orderBy: ['id', 'desc'] })
}

export async function getComparison(db: Db, id: number, userId: number): Promise<ProfileComparison | null> {
  await failStale(userId)
  return db.findOne(profileComparisons, { where: { id, user_id: userId } })
}

// Looks the picks up on first view when that hasn't happened, and keeps what it
// finds. With the catalog down they are shown bare, and the next view tries again.
export async function loadResult(db: Db, comparison: ProfileComparison): Promise<ComparisonResult | null> {
  if (!comparison.result) return null
  const result = JSON.parse(comparison.result) as ComparisonResult
  if (!needsDetails(result)) return result
  try {
    const detailed = await withDetails(result, comparison.media_type)
    await db.update(profileComparisons, comparison.id, { result: JSON.stringify(detailed) })
    return detailed
  } catch (error) {
    log.warn('picks could not be looked up', error)
    return result
  }
}

export function answersOf(comparison: ProfileComparison): ComparisonAnswers | null {
  return comparison.answers ? (JSON.parse(comparison.answers) as ComparisonAnswers) : null
}

async function loadTags(userId: number, mediaType: MediaType): Promise<Map<number, string[]>> {
  const { rows } = await pool.query<{ tags: string }>(
    `select tags from profile_comparisons
      where user_id = $1 and media_type = $2 and tags is not null
      order by id desc limit 1`,
    [userId, mediaType],
  )
  if (!rows[0]) return new Map()
  const saved = JSON.parse(rows[0].tags) as { version: number; titles: [number, string[]][] }
  return new Map(saved.version === VOCABULARY_VERSION ? saved.titles : [])
}

// The new comparison's id and the work behind it, or null when one is already
// running. The insert decides, against the partial unique index, so two
// requests together can't both start one.
export async function startComparison(
  db: Db,
  user: User,
  mediaType: MediaType,
): Promise<{ id: number; finished: Promise<void> } | null> {
  await failStale(user.id)
  const { rows } = await pool.query<{ id: number }>(
    `insert into profile_comparisons (user_id, media_type, status, progress, created_at, updated_at)
     values ($1, $2, 'running', 'Starting', $3, $3)
     on conflict (user_id) where status = 'running' do nothing
     returning id`,
    [user.id, mediaType, Date.now()],
  )
  if (!rows[0]) return null
  const { id } = rows[0]
  return { id, finished: withLogContext({ user: user.id }, () => run(db, id, user, mediaType)) }
}

async function run(db: Db, id: number, user: User, mediaType: MediaType): Promise<void> {
  const save = (columns: Partial<ProfileComparison>) =>
    db.updateMany(
      profileComparisons,
      { ...columns, updated_at: Date.now() },
      { where: { id, status: 'running' } },
    )
  const heartbeat = setInterval(() => void save({}).catch(() => {}), HEARTBEAT_MS)

  try {
    const tags = await loadTags(user.id, mediaType)
    const result = await compareProfiles({
      label: displayLabel(user),
      mediaType,
      settings: profileSettingsFor(user),
      log: await listUserMediaLog(db, user.id, { type: mediaType }),
      tags,
      onTags: async () => {
        await save({ tags: JSON.stringify({ version: VOCABULARY_VERSION, titles: [...tags] }) })
      },
      onProgress: async (progress) => {
        await save({ progress })
      },
    })
    await save({ status: 'ready', result: JSON.stringify(result) })
  } catch (error) {
    log.error('comparison failed', error)
    await save({
      status: 'failed',
      error: error instanceof GenerationError ? error.message : 'Something went wrong. Start again.',
    }).catch(() => {})
  } finally {
    clearInterval(heartbeat)
  }
}

// Once only: after the first answers the page says which list was which.
export async function answerComparison(
  id: number,
  userId: number,
  answers: ComparisonAnswers,
): Promise<void> {
  await pool.query(
    `update profile_comparisons set answers = $3, updated_at = $4
      where id = $1 and user_id = $2 and status = 'ready' and answers is null`,
    [id, userId, JSON.stringify(answers), Date.now()],
  )
}
