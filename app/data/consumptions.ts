import { pool, type Db } from './db.ts'
import { earlierConsumptions, type UserMediaInteraction } from './schema.ts'

// Every time a member has finished a title, each with its own rating and note:
// the interaction itself for the latest, earlier_consumptions for the ones
// before it. See the 20261220120000 migration for why the log keeps one row per
// title.

// `latest` is the time on the interaction itself, which has no id of its own.
export type ConsumptionKey = number | 'latest'

// What was thought of one time through. `rating` and `disliked` are one answer
// in two columns, as on the log — parseRatingSubmission keeps them consistent.
export interface TimeOpinion {
  rating: number | null
  disliked: boolean | null
  notes: string | null
}

export interface Consumption extends TimeOpinion {
  key: ConsumptionKey
  at: number | null
}

// A time through as either table stores it: the log's consumed_at is typed
// non-null though old rows hold null, an earlier time's says so.
interface FinishedRow {
  consumed_at: number | null
  rating: number | null
  disliked: boolean | null
  notes: string | null
}

// Whether the row records a finish at all, and so has a time to push out when
// it is logged again. A date with any status counts: a title being reread is
// in progress, and was still finished before.
function hasFinished(interaction: { status: string; consumed_at: number | null }): boolean {
  return interaction.status === 'consumed' || interaction.consumed_at != null
}

// The latest time, with what was thought of it, moves to earlier_consumptions
// and the log takes the new one. One statement, so two quick submits can't
// both push out the same time: the second waits on the row lock and then reads
// what the first one wrote.
export async function logAgain(
  interactionId: number,
  userId: number,
  opinion: TimeOpinion,
  at = Date.now(),
): Promise<boolean> {
  const { rowCount } = await pool.query(
    `with target as (
       select id, status, consumed_at, rating, disliked, notes
         from user_media_interactions
        where id = $1 and user_id = $2
          for update
     ), pushed as (
       insert into earlier_consumptions (interaction_id, consumed_at, rating, disliked, notes, created_at)
       select id, consumed_at, rating, disliked, notes, $3
         from target
        where status = 'consumed' or consumed_at is not null
     )
     update user_media_interactions i
        set status = 'consumed', consumed_at = $3, updated_at = $3,
            rating = $4, disliked = $5, notes = $6
       from target
      where i.id = target.id`,
    [interactionId, userId, at, opinion.rating, opinion.disliked, opinion.notes],
  )
  return rowCount === 1
}

// Rewrites what was thought of one time through. The latest is the log's own
// rating and note, so changing it is editing the log, and counts as activity on
// it; an earlier one is history, and doesn't move the log up the list.
export async function updateConsumption(
  interactionId: number,
  userId: number,
  key: ConsumptionKey,
  opinion: TimeOpinion,
): Promise<boolean> {
  const values = [opinion.rating, opinion.disliked, opinion.notes, interactionId, userId]
  const { rowCount } =
    key === 'latest'
      ? await pool.query(
          `update user_media_interactions
              set rating = $1, disliked = $2, notes = $3, updated_at = $6
            where id = $4 and user_id = $5`,
          [...values, Date.now()],
        )
      : await pool.query(
          `update earlier_consumptions e
              set rating = $1, disliked = $2, notes = $3
             from user_media_interactions i
            where e.id = $6 and e.interaction_id = i.id and i.id = $4 and i.user_id = $5`,
          [...values, key],
        )
  return rowCount === 1
}

// For updateInteraction: finishing a title that is in progress and was
// finished before is finishing it again, as logAgain would record it.
export function isRefinish(
  existing: Pick<UserMediaInteraction, 'status' | 'consumed_at'>,
  nextStatus: UserMediaInteraction['status'],
): boolean {
  return nextStatus === 'consumed' && existing.status === 'in_progress' && existing.consumed_at != null
}

export async function recordEarlierConsumption(
  db: Db,
  interactionId: number,
  row: FinishedRow,
): Promise<void> {
  await db.create(earlierConsumptions, {
    interaction_id: interactionId,
    consumed_at: row.consumed_at ?? null,
    rating: row.rating ?? null,
    disliked: row.disliked ?? null,
    notes: row.notes ?? null,
    created_at: Date.now(),
  })
}

function opinionOf(row: FinishedRow): TimeOpinion {
  return { rating: row.rating ?? null, disliked: row.disliked ?? null, notes: row.notes ?? null }
}

// Newest first. Empty for a row that records no finish.
export async function listConsumptions(
  db: Db,
  interaction: Pick<UserMediaInteraction, 'id' | 'status'> & FinishedRow,
): Promise<Consumption[]> {
  if (!hasFinished(interaction)) return []
  const earlier = await db.findMany(earlierConsumptions, { where: { interaction_id: interaction.id } })
  return [
    { key: 'latest' as const, at: interaction.consumed_at ?? null, ...opinionOf(interaction) },
    ...earlier
      .map((row) => ({ key: row.id, at: row.consumed_at ?? null, ...opinionOf(row) }))
      .sort(newestFirst),
  ]
}

// Undated times sort last: they are from before dates were recorded.
function newestFirst(a: Consumption, b: Consumption): number {
  if (a.at == null || b.at == null) return a.at == null ? (b.at == null ? 0 : 1) : -1
  return b.at - a.at
}

// Takes back one time through, for a "log again" pressed by mistake or a date
// that was never right. Forgetting the latest promotes the newest earlier one,
// rating and note included, in its place. The last time left can't be
// forgotten this way: that is deleting the log, or changing its status, which
// say what the member means.
export async function forgetConsumption(
  interactionId: number,
  userId: number,
  key: ConsumptionKey,
): Promise<boolean> {
  if (key !== 'latest') {
    const { rowCount } = await pool.query(
      `delete from earlier_consumptions e
        using user_media_interactions i
        where e.id = $1 and e.interaction_id = i.id and i.id = $2 and i.user_id = $3`,
      [key, interactionId, userId],
    )
    return rowCount === 1
  }

  const { rowCount } = await pool.query(
    `with target as (
       select id from user_media_interactions where id = $1 and user_id = $2 for update
     ), promoted as (
       delete from earlier_consumptions
        where id = (
          select e.id
            from earlier_consumptions e
            join target on target.id = e.interaction_id
           order by e.consumed_at desc nulls last, e.id desc
           limit 1
        )
       returning interaction_id, consumed_at, rating, disliked, notes
     )
     update user_media_interactions i
        set consumed_at = promoted.consumed_at, rating = promoted.rating,
            disliked = promoted.disliked, notes = promoted.notes
       from promoted
      where i.id = promoted.interaction_id`,
    [interactionId, userId],
  )
  return rowCount === 1
}

// Two logs of one title becoming one, when a rematch merges catalog entries:
// the losing log's finishes are times through the same work, so they join the
// survivor's earlier ones rather than going with the loser.
export async function foldConsumptionsInto(
  db: Db,
  loser: Pick<UserMediaInteraction, 'id' | 'status'> & FinishedRow,
  survivorId: number,
): Promise<void> {
  await pool.query('update earlier_consumptions set interaction_id = $1 where interaction_id = $2', [
    survivorId,
    loser.id,
  ])
  if (hasFinished(loser)) await recordEarlierConsumption(db, survivorId, loser)
}
