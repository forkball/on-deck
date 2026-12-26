import { logger, withLogContext } from '../../log.ts'
import { pool, type Db } from '../db.ts'
import { GenerationError } from '../recommendations/errors.ts'
import { promptComparisons, type PromptComparison, type User } from '../schema.ts'
import { runComparison, type ComparisonChoice, type ComparisonResult } from './compare.ts'
import { serializeSetups } from './levers.ts'
import { scoreboard, type ComparisonAnswers, type Score } from './outcome.ts'
const log = logger('comparison')

// Runs in the process that took the request rather than through a queue, so a
// deploy ends it. A missed heartbeat is how the row finds out.
const HEARTBEAT_MS = 20_000
const STALE_MS = 3 * 60_000

export const MAX_RUNNING = 3

async function failStale(userId: number): Promise<void> {
  await pool.query(
    `update prompt_comparisons
        set status = 'failed', error = 'It was interrupted partway. Start again.'
      where user_id = $1 and status = 'running' and updated_at < $2`,
    [userId, Date.now() - STALE_MS],
  )
}

export async function listComparisons(db: Db, userId: number): Promise<PromptComparison[]> {
  await failStale(userId)
  return db.findMany(promptComparisons, { where: { user_id: userId }, orderBy: ['id', 'desc'] })
}

export async function getComparison(db: Db, id: number, userId: number): Promise<PromptComparison | null> {
  await failStale(userId)
  return db.findOne(promptComparisons, { where: { id, user_id: userId } })
}

export function resultOf(comparison: PromptComparison): ComparisonResult | null {
  return comparison.result ? withSides(JSON.parse(comparison.result) as StoredResult) : null
}

// A round as it was stored when a comparison held one setup.
interface PairRound {
  changed: unknown
  today: unknown
  changedIs: 'A' | 'B'
}

type StoredResult = Omit<ComparisonResult, 'rounds'> & { rounds: (PairRound | { sides: unknown[] })[] }

function withSides({ rounds, ...result }: StoredResult): ComparisonResult {
  return {
    ...result,
    added: result.added ?? [],
    rounds: rounds.map((round) => {
      if ('sides' in round) return round
      const { changed, today, changedIs, ...rest } = round
      return { ...rest, sides: [today, changed], order: changedIs === 'A' ? [1, 0] : [0, 1] }
    }),
  } as ComparisonResult
}

export function answersOf(comparison: PromptComparison): ComparisonAnswers | null {
  return comparison.answers ? (JSON.parse(comparison.answers) as ComparisonAnswers) : null
}

export function scoresOf(comparisons: PromptComparison[]): Score[] {
  return scoreboard(
    comparisons.flatMap((comparison) => {
      const result = resultOf(comparison)
      const answers = answersOf(comparison)
      return result && answers
        ? [{ levers: comparison.levers, mediaType: comparison.media_type, result, answers }]
        : []
    }),
  )
}

// The new comparison's id, its work carrying on behind it, or null when the same
// one or MAX_RUNNING others are running. A partial unique index refuses the same
// one, so a double tap can't start it twice.
export async function startComparison(
  db: Db,
  user: User,
  { kind, mediaType, setups }: ComparisonChoice,
): Promise<number | null> {
  await failStale(user.id)
  const { rows } = await pool.query<{ id: number }>(
    `insert into prompt_comparisons (user_id, kind, media_type, levers, status, progress, created_at, updated_at)
     select $1::integer, $2, $3, $4, 'running', 'Starting', $5::bigint, $5::bigint
      where (select count(*) from prompt_comparisons where user_id = $1 and status = 'running') < $6
     on conflict (user_id, kind, media_type, levers) where status = 'running' do nothing
     returning id`,
    [user.id, kind, mediaType, serializeSetups(setups), Date.now(), MAX_RUNNING],
  )
  if (!rows[0]) return null
  const { id } = rows[0]
  void withLogContext({ user: user.id }, () => run(db, id, user, { kind, mediaType, setups }))
  return id
}

async function run(db: Db, id: number, user: User, chosen: ComparisonChoice): Promise<void> {
  const save = (columns: Partial<PromptComparison>) =>
    db.updateMany(
      promptComparisons,
      { ...columns, updated_at: Date.now() },
      { where: { id, status: 'running' } },
    )
  const heartbeat = setInterval(() => void save({}).catch(() => {}), HEARTBEAT_MS)

  try {
    const result = await runComparison({
      db,
      user,
      ...chosen,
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

// Once only: after the first answers the page says which was which.
export async function answerComparison(
  id: number,
  userId: number,
  answers: ComparisonAnswers,
): Promise<void> {
  await pool.query(
    `update prompt_comparisons set answers = $3, updated_at = $4
      where id = $1 and user_id = $2 and status = 'ready' and answers is null`,
    [id, userId, JSON.stringify(answers), Date.now()],
  )
}
