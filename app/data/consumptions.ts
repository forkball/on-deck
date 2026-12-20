import { pool, type Db } from './db.ts'
import { earlierConsumptions, type UserMediaInteraction } from './schema.ts'

// Every time a member has finished a title: the interaction's own consumed_at
// for the latest, earlier_consumptions for the ones before it. See the
// 20261220120000 migration for why the log keeps one row per title.

// `latest` is the time on the interaction itself, which has no id of its own.
export type ConsumptionKey = number | 'latest'

export interface Consumption {
  key: ConsumptionKey
  at: number | null
}

// Whether the row records a finish at all, and so has a time to push out when
// it is logged again. A date with any status counts: a title being reread is
// in progress, and was still finished before.
function hasFinished(interaction: Pick<UserMediaInteraction, 'status' | 'consumed_at'>): boolean {
  return interaction.status === 'consumed' || interaction.consumed_at != null
}

// One statement, so two quick clicks can't both push out the same date: the
// second waits on the row lock and then reads the first one's consumed_at.
export async function logAgain(interactionId: number, userId: number, at = Date.now()): Promise<boolean> {
  const { rowCount } = await pool.query(
    `with target as (
       select id, status, consumed_at
         from user_media_interactions
        where id = $1 and user_id = $2
          for update
     ), pushed as (
       insert into earlier_consumptions (interaction_id, consumed_at, created_at)
       select id, consumed_at, $3
         from target
        where status = 'consumed' or consumed_at is not null
     )
     update user_media_interactions i
        set status = 'consumed', consumed_at = $3, updated_at = $3
       from target
      where i.id = target.id`,
    [interactionId, userId, at],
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
  consumedAt: number | null,
): Promise<void> {
  await db.create(earlierConsumptions, {
    interaction_id: interactionId,
    consumed_at: consumedAt,
    created_at: Date.now(),
  })
}

// Newest first. Empty for a row that records no finish.
export async function listConsumptions(
  db: Db,
  interaction: Pick<UserMediaInteraction, 'id' | 'status' | 'consumed_at'>,
): Promise<Consumption[]> {
  if (!hasFinished(interaction)) return []
  const earlier = await db.findMany(earlierConsumptions, { where: { interaction_id: interaction.id } })
  return [
    { key: 'latest' as const, at: interaction.consumed_at ?? null },
    ...earlier.map((row) => ({ key: row.id, at: row.consumed_at ?? null })).sort(newestFirst),
  ]
}

// Undated times sort last: they are from before dates were recorded.
function newestFirst(a: Consumption, b: Consumption): number {
  if (a.at == null || b.at == null) return a.at == null ? (b.at == null ? 0 : 1) : -1
  return b.at - a.at
}

// Takes back one time through, for a "log again" pressed by mistake or a date
// that was never right. Forgetting the latest promotes the newest earlier one
// in its place. The last time left can't be forgotten this way: that is
// deleting the log, or changing its status, which say what the member means.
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
       returning interaction_id, consumed_at
     )
     update user_media_interactions i
        set consumed_at = promoted.consumed_at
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
  loser: Pick<UserMediaInteraction, 'id' | 'status' | 'consumed_at'>,
  survivorId: number,
): Promise<void> {
  await pool.query('update earlier_consumptions set interaction_id = $1 where interaction_id = $2', [
    survivorId,
    loser.id,
  ])
  if (hasFinished(loser)) await recordEarlierConsumption(db, survivorId, loser.consumed_at ?? null)
}
