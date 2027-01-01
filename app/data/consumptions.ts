import { pool, type Db } from './db.ts'
import { earlierConsumptions, type UserMediaInteraction } from './schema.ts'

// Every time a member has finished a title, each with its own rating and note:
// the interaction itself for the latest, earlier_consumptions for the ones
// before it. See the 20261231120000 migration for why the log keeps one row per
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

// What an earlier time through said of the title, without its note: enough to
// show whether liking it has grown or faded.
export interface EarlierRating {
  rating: number | null
  disliked: boolean | null
}

// One time's answer in a trajectory: the rating, or which of the other two
// answers it was.
type TimeVerdict = number | 'disliked' | 'unrated'

// Every time through, oldest first and ending with the latest on the log, for
// a title finished more than once; null for one finished once, which has no
// trajectory to show. Notes stay out: only the latest time's note is shared.
export function ratingsOverTime(entry: {
  interaction: EarlierRating
  earlierRatings?: readonly EarlierRating[]
}): TimeVerdict[] | null {
  if (!entry.earlierRatings?.length) return null
  return [...entry.earlierRatings, entry.interaction].map(({ rating, disliked }) =>
    disliked ? 'disliked' : (rating ?? 'unrated'),
  )
}

// The trajectory as one field of a log's signature or fingerprint, or no field
// at all for a title finished once, so that one signs as it did before
// trajectories were sent and no stored taste profile goes stale on deploy.
export function trajectoryField(entry: Parameters<typeof ratingsOverTime>[0]): string[] {
  const trajectory = ratingsOverTime(entry)
  return trajectory ? [trajectory.join(',')] : []
}

export interface Consumption extends TimeOpinion {
  key: ConsumptionKey
  at: number | null
}

// A UTC day, for comparing two moments by the day they fall on.
const DAY_MS = 86_400_000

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
// what the first one wrote. A backdated time then goes behind any newer one —
// see keepNewestOnLog.
export async function logAgain(
  interactionId: number,
  userId: number,
  opinion: TimeOpinion,
  at = Date.now(),
): Promise<boolean> {
  const now = Date.now()
  const { rowCount } = await pool.query(
    `with target as (
       select id, status, consumed_at, rating, disliked, notes
         from user_media_interactions
        where id = $1 and user_id = $2
          for update
     ), pushed as (
       insert into earlier_consumptions (interaction_id, consumed_at, rating, disliked, notes, created_at)
       select id, consumed_at, rating, disliked, notes, $7
         from target
        where status = 'consumed' or consumed_at is not null
     )
     update user_media_interactions i
        set status = 'consumed', consumed_at = $3, updated_at = $7,
            rating = $4, disliked = $5, notes = $6
       from target
      where i.id = target.id`,
    [interactionId, userId, at, opinion.rating, opinion.disliked, opinion.notes, now],
  )
  if (rowCount !== 1) return false
  await keepNewestOnLog(interactionId)
  return true
}

// Rewrites one time through: what was thought of it, and its day when `at` is
// given. A day that comes back unchanged keeps the moment it stood for, so an
// edit that only touched the note doesn't move a time to midnight.
//
// The latest is the log's own rating and note, so changing it is editing the
// log, and counts as activity on it; an earlier one is history, and doesn't
// move the log up the list.
export async function updateConsumption(
  interactionId: number,
  userId: number,
  key: ConsumptionKey,
  opinion: TimeOpinion,
  at: number | null = null,
): Promise<boolean> {
  const values = [opinion.rating, opinion.disliked, opinion.notes, interactionId, userId, at]
  const day = `case when $6::bigint is null or consumed_at / ${DAY_MS} = $6::bigint / ${DAY_MS}
                    then consumed_at else $6::bigint end`
  const { rowCount } =
    key === 'latest'
      ? await pool.query(
          `update user_media_interactions
              set rating = $1, disliked = $2, notes = $3, consumed_at = ${day}, updated_at = $7
            where id = $4 and user_id = $5`,
          [...values, Date.now()],
        )
      : await pool.query(
          `update earlier_consumptions e
              set rating = $1, disliked = $2, notes = $3, consumed_at = ${day.replaceAll('consumed_at', 'e.consumed_at')}
             from user_media_interactions i
            where e.id = $7 and e.interaction_id = i.id and i.id = $4 and i.user_id = $5`,
          [...values, key],
        )
  if (rowCount !== 1) return false
  await keepNewestOnLog(interactionId)
  return true
}

// The log row holds the newest time through, which is what every reader of
// the log takes it to mean. A date change or a backdated rewatch can leave an
// earlier time newer than it; this swaps the two, date, rating and note
// together, in one statement so both rows are read before either is written.
// An undated time never displaces a dated one.
export async function keepNewestOnLog(interactionId: number): Promise<void> {
  await pool.query(
    `with log as (
       select id, consumed_at, rating, disliked, notes
         from user_media_interactions where id = $1 for update
     ), newer as (
       select e.id, e.consumed_at, e.rating, e.disliked, e.notes
         from earlier_consumptions e, log
        where e.interaction_id = log.id
          and e.consumed_at is not null
          and (log.consumed_at is null or e.consumed_at > log.consumed_at)
        order by e.consumed_at desc, e.id desc
        limit 1
     ), demoted as (
       update earlier_consumptions e
          set consumed_at = log.consumed_at, rating = log.rating, disliked = log.disliked, notes = log.notes
         from log, newer
        where e.id = newer.id
     )
     update user_media_interactions i
        set consumed_at = newer.consumed_at, rating = newer.rating, disliked = newer.disliked, notes = newer.notes
       from newer
      where i.id = $1`,
    [interactionId],
  )
}

// For updateInteraction: finishing a title that was finished before and has
// since been moved off finished (back in progress, onto the watchlist, set
// aside) is finishing it again, as logAgain would record it. Saving a log that
// is already finished is an edit of the latest time.
export function isRefinish(
  existing: Pick<UserMediaInteraction, 'status' | 'consumed_at'>,
  nextStatus: UserMediaInteraction['status'],
): boolean {
  return nextStatus === 'consumed' && existing.status !== 'consumed' && existing.consumed_at != null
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
