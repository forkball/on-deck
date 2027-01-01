import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { forgetConsumption, listConsumptions, logAgain, updateConsumption } from '../app/data/consumptions.ts'
import {
  listUserMediaLog,
  logInteraction,
  rematchMediaItem,
  updateInteraction,
} from '../app/data/mediaItems.ts'
import { userMediaInteractions } from '../app/data/schema.ts'
import { get, loginAs, post } from './support/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp, type TestUser } from './support/db.ts'

// Logging a title again: the latest time through stays on the log row, the
// ones before it move to earlier_consumptions.
describe('logging a title again', { skip: skipWithoutDatabase }, () => {
  let me: TestUser
  let other: TestUser
  let cookie: string
  let itemId: number
  let interactionId: number

  const DAY = 86_400_000
  const FIRST = Date.UTC(2024, 0, 1)
  const UNRATED = { rating: null, disliked: null, notes: null }

  // Each time through as [rating, disliked, notes], newest first.
  const opinions = async () => {
    const interaction = await db.find(userMediaInteractions, interactionId)
    return (await listConsumptions(db, interaction!)).map(({ rating, disliked, notes }) => [
      rating,
      disliked,
      notes,
    ])
  }

  const times = async () => {
    const interaction = await db.find(userMediaInteractions, interactionId)
    return (await listConsumptions(db, interaction!)).map(({ at }) => at)
  }

  before(async () => {
    const login = await loginAs('consumptions')
    me = login.user
    cookie = login.cookie
    other = await insertUser('consumptions-other')
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, 'Rewatch Fixture', '{}'::jsonb, $2) returning id`,
      [`consumptions-${uniqueStamp()}`, Date.now()],
    )
    itemId = rows[0].id
  })

  beforeEach(async () => {
    await pool.query('delete from user_media_interactions where user_id = $1', [me.id])
    await logInteraction(db, me.id, itemId, { status: 'consumed', consumedAt: FIRST })
    const row = await db.findOne(userMediaInteractions, { where: { user_id: me.id, media_item_id: itemId } })
    interactionId = row!.id
  })

  after(async () => {
    await deleteUsers([me.id, other.id])
    await pool.query('delete from media_items where id = $1', [itemId])
    await pool.end()
  })

  it('keeps every time through, newest first', async () => {
    assert.deepEqual(await times(), [FIRST])
    assert.equal(await logAgain(interactionId, me.id, UNRATED, FIRST + DAY), true)
    assert.equal(await logAgain(interactionId, me.id, UNRATED, FIRST + 2 * DAY), true)
    assert.deepEqual(await times(), [FIRST + 2 * DAY, FIRST + DAY, FIRST])

    const [entry] = await listUserMediaLog(db, me.id)
    assert.equal(entry.earlierCount, 2)
    assert.deepEqual(entry.earlierRatings, [
      { rating: null, disliked: null },
      { rating: null, disliked: null },
    ])
    assert.equal(entry.interaction.consumed_at, FIRST + 2 * DAY)
  })

  it('gives each time its own rating and note, the latest being the log', async () => {
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', rating: 3, notes: 'fine' })
    await logAgain(interactionId, me.id, { rating: null, disliked: true, notes: 'worse' }, FIRST + DAY)
    await logAgain(
      interactionId,
      me.id,
      { rating: 4.5, disliked: null, notes: 'it clicked' },
      FIRST + 2 * DAY,
    )

    assert.deepEqual(await opinions(), [
      [4.5, null, 'it clicked'],
      [null, true, 'worse'],
      [3, null, 'fine'],
    ])
    const log = await db.find(userMediaInteractions, interactionId)
    assert.equal(log!.rating, 4.5)
    assert.equal(log!.notes, 'it clicked')
  })

  it('rewrites one time, earlier or latest, and leaves the others', async () => {
    await logAgain(interactionId, me.id, { rating: 4, disliked: null, notes: 'second' }, FIRST + DAY)
    const interaction = await db.find(userMediaInteractions, interactionId)
    const [, earlier] = await listConsumptions(db, interaction!)

    assert.equal(await updateConsumption(interactionId, me.id, earlier.key, { ...UNRATED, rating: 2 }), true)
    assert.equal(
      await updateConsumption(interactionId, me.id, 'latest', { ...UNRATED, notes: 'redone' }),
      true,
    )
    assert.deepEqual(await opinions(), [
      [null, null, 'redone'],
      [2, null, null],
    ])

    assert.equal(await updateConsumption(interactionId, other.id, earlier.key, UNRATED), false)
    assert.equal(await updateConsumption(interactionId, other.id, 'latest', UNRATED), false)
  })

  it('promotes the rating and note with the time when the latest is forgotten', async () => {
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', rating: 3, notes: 'first' })
    await logAgain(interactionId, me.id, { rating: 5, disliked: null, notes: 'second' }, FIRST + DAY)
    await forgetConsumption(interactionId, me.id, 'latest')

    const log = await db.find(userMediaInteractions, interactionId)
    assert.deepEqual([log!.consumed_at, log!.rating, log!.notes], [FIRST, 3, 'first'])
  })

  it("refuses someone else's log", async () => {
    assert.equal(await logAgain(interactionId, other.id, UNRATED), false)
    assert.equal(await forgetConsumption(interactionId, other.id, 'latest'), false)
    assert.deepEqual(await times(), [FIRST])
  })

  it('forgets an earlier time, or the latest by promoting the one before it', async () => {
    await logAgain(interactionId, me.id, UNRATED, FIRST + DAY)
    await logAgain(interactionId, me.id, UNRATED, FIRST + 2 * DAY)
    const interaction = await db.find(userMediaInteractions, interactionId)
    const [, middle] = await listConsumptions(db, interaction!)

    assert.equal(await forgetConsumption(interactionId, me.id, middle.key), true)
    assert.deepEqual(await times(), [FIRST + 2 * DAY, FIRST])

    assert.equal(await forgetConsumption(interactionId, me.id, 'latest'), true)
    assert.deepEqual(await times(), [FIRST])

    // The last one left goes by deleting the log, not this.
    assert.equal(await forgetConsumption(interactionId, me.id, 'latest'), false)
    assert.deepEqual(await times(), [FIRST])
  })

  it('counts finishing an in-progress reread as another time through', async () => {
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', rating: 3, notes: 'first read' })
    await updateInteraction(db, interactionId, me.id, { status: 'in_progress' })
    assert.deepEqual(await times(), [FIRST])
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', rating: 4, notes: 'second read' })
    assert.deepEqual(await opinions(), [
      [4, null, 'second read'],
      [3, null, 'first read'],
    ])
    const [latest, earlier] = await times()
    assert.ok(latest! > FIRST)
    assert.equal(earlier, FIRST)

    // Saving an already finished log is an edit, not another time.
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', notes: 'still good' })
    assert.equal((await times()).length, 2)
  })

  it('counts finishing again from the watchlist as another time through', async () => {
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', rating: 3, notes: 'first watch' })
    await updateInteraction(db, interactionId, me.id, { status: 'want_to_consume' })
    // Back on the watchlist, the times through stay.
    assert.deepEqual(await times(), [FIRST])
    await updateInteraction(db, interactionId, me.id, {
      status: 'consumed',
      rating: 5,
      notes: 'better the second time',
      consumedAt: FIRST + 10 * DAY,
    })
    assert.deepEqual(await times(), [FIRST + 10 * DAY, FIRST])
    assert.deepEqual(await opinions(), [
      [5, null, 'better the second time'],
      [3, null, 'first watch'],
    ])
  })

  it('records nothing for a title never finished', async () => {
    await pool.query(
      "update user_media_interactions set status = 'want_to_consume', consumed_at = null where id = $1",
      [interactionId],
    )
    assert.deepEqual(await times(), [])
    await logAgain(interactionId, me.id, UNRATED, FIRST)
    assert.deepEqual(await times(), [FIRST])
  })

  it('goes with the log when it is deleted', async () => {
    await logAgain(interactionId, me.id, UNRATED)
    await db.delete(userMediaInteractions, interactionId)
    const { rows } = await pool.query('select 1 from earlier_consumptions where interaction_id = $1', [
      interactionId,
    ])
    assert.equal(rows.length, 0)
  })

  it("keeps the losing log's finishes when a rematch merges two entries", async () => {
    const externalId = `consumptions-merge-${uniqueStamp()}`
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, 'Merge Target', '{}'::jsonb, $2) returning id`,
      [externalId, Date.now()],
    )
    const targetId = rows[0].id
    try {
      await logAgain(interactionId, me.id, UNRATED, FIRST + DAY)
      // Older than the fixture's log, so the fixture's survives the merge.
      await pool.query(
        `insert into user_media_interactions
           (user_id, media_item_id, status, consumed_at, rating, notes, created_at, updated_at)
         values ($1, $2, 'consumed', $3, 2.5, 'the other entry', 0, 0)`,
        [me.id, targetId, FIRST - DAY],
      )

      const outcome = await rematchMediaItem(db, 'movie', itemId, externalId, async () => null, 'test', '')
      assert.equal(outcome.ok && outcome.merged, true)

      const survivor = await db.findOne(userMediaInteractions, {
        where: { user_id: me.id, media_item_id: targetId },
      })
      assert.deepEqual(
        (await listConsumptions(db, survivor!)).map(({ at }) => at),
        [FIRST + DAY, FIRST, FIRST - DAY],
      )
      const [, , merged] = await listConsumptions(db, survivor!)
      assert.deepEqual([merged.rating, merged.notes], [2.5, 'the other entry'])
    } finally {
      // The merge deleted the fixture's item; put one back for the tests after.
      await pool.query('delete from user_media_interactions where media_item_id = $1', [targetId])
      await pool.query('delete from media_items where id = $1', [targetId])
      const { rows: restored } = await pool.query<{ id: number }>(
        `insert into media_items (type, external_source, external_id, title, metadata, created_at)
         values ('movie', 'test', $1, 'Rewatch Fixture', '{}'::jsonb, $2) returning id`,
        [`consumptions-${uniqueStamp()}`, Date.now()],
      )
      itemId = restored[0].id
    }
  })

  it('changes the day of a time, keeping its moment when the day is unchanged', async () => {
    const LATEST = FIRST + 10 * DAY + 3_600_000
    await logAgain(interactionId, me.id, UNRATED, LATEST)
    const [, earlier] = await listConsumptions(db, (await db.find(userMediaInteractions, interactionId))!)

    assert.equal(await updateConsumption(interactionId, me.id, 'latest', UNRATED, FIRST + 10 * DAY), true)
    assert.equal(await updateConsumption(interactionId, me.id, earlier.key, UNRATED, FIRST - DAY), true)
    assert.deepEqual(await times(), [LATEST, FIRST - DAY])
  })

  it('keeps the newest time on the log when a date passes another', async () => {
    await logAgain(interactionId, me.id, { rating: 4, disliked: false, notes: 'second' }, FIRST + DAY)
    await updateConsumption(
      interactionId,
      me.id,
      'latest',
      { rating: 4, disliked: false, notes: 'second' },
      FIRST - DAY,
    )

    assert.deepEqual(await times(), [FIRST, FIRST - DAY])
    assert.deepEqual(await opinions(), [
      [null, null, null],
      [4, false, 'second'],
    ])
    const log = await db.find(userMediaInteractions, interactionId)
    assert.equal(log!.consumed_at, FIRST)
  })

  it('lists each earlier rating with the log, oldest first', async () => {
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', rating: 4.5 })
    await logAgain(interactionId, me.id, { rating: 3, disliked: null, notes: null }, FIRST + DAY)
    await logAgain(interactionId, me.id, { rating: null, disliked: true, notes: null }, FIRST + 2 * DAY)
    // Backdated before the first: still listed in the order watched.
    await logAgain(interactionId, me.id, { rating: 5, disliked: null, notes: null }, FIRST - DAY)

    const [entry] = await listUserMediaLog(db, me.id)
    assert.deepEqual(entry.earlierRatings, [
      { rating: 5, disliked: null },
      { rating: 4.5, disliked: null },
      { rating: 3, disliked: null },
    ])
    assert.equal(entry.interaction.disliked, true)
  })

  it('puts a backdated rewatch behind the newer time', async () => {
    await logAgain(interactionId, me.id, { rating: 3, disliked: false, notes: 'years ago' }, FIRST - 30 * DAY)
    assert.deepEqual(await times(), [FIRST, FIRST - 30 * DAY])
    assert.deepEqual((await opinions())[1], [3, false, 'years ago'])
  })

  it('redates the log through its own form', async () => {
    await updateInteraction(db, interactionId, me.id, { status: 'consumed', consumedAt: FIRST + 5 * DAY })
    assert.deepEqual(await times(), [FIRST + 5 * DAY])
  })

  it('loads one time into the edit modal, and dates through the routes', async () => {
    await logAgain(interactionId, me.id, { rating: 2, disliked: false, notes: 'second' }, FIRST + DAY)
    const [, earlier] = await listConsumptions(db, (await db.find(userMediaInteractions, interactionId))!)

    const page = await get(`/movies/${itemId}`, cookie)
    assert.match(page.body, /Which time\?/)
    // One time's form on the page, however many times there are.
    assert.equal(page.body.match(/Remove this time/g)?.length, 1)

    const panel = await get(`/movies/${itemId}?time=${earlier.key}`, cookie, { 'X-Remix-Target': 'log-time' })
    assert.equal(panel.status, 200)
    assert.match(panel.body, /Which time\?/)
    assert.match(panel.body, /value="2024-01-01"/)
    assert.doesNotMatch(panel.body, /<html/i)

    const redate = await post(
      `/interactions/${interactionId}/times/${earlier.key}`,
      { _method: 'PUT', rating: '2', notes: '', date: '2023-06-01' },
      cookie,
    )
    assert.equal(redate.status, 303)
    assert.deepEqual(await times(), [FIRST + DAY, Date.UTC(2023, 5, 1)])

    const bad = await post(
      `/interactions/${interactionId}/again`,
      { rating: '', notes: '', date: '2023-02-30' },
      cookie,
    )
    assert.equal(bad.status, 400)
  })

  it('ignores a date sent with a status that is not finished', async () => {
    await pool.query('delete from user_media_interactions where user_id = $1', [me.id])
    const before = Date.now()
    const log = await post(`/movies/${itemId}/log`, { status: 'want_to_consume', date: '2023-06-01' }, cookie)
    assert.equal(log.status, 303)

    const row = await db.findOne(userMediaInteractions, { where: { user_id: me.id, media_item_id: itemId } })
    assert.equal(row!.status, 'want_to_consume')
    assert.equal(row!.consumed_at, null)
    assert.ok(row!.updated_at >= before, 'the new log sorts as just logged, not backdated')
  })

  it('logs again and takes it back through the routes', async () => {
    const again = await post(`/interactions/${interactionId}/again`, { rating: '4', notes: 'again' }, cookie)
    assert.equal(again.status, 303)
    assert.equal((await times()).length, 2)

    const edit = await post(
      `/interactions/${interactionId}/times/latest`,
      { _method: 'PUT', rating: 'disliked', notes: '' },
      cookie,
    )
    assert.equal(edit.status, 303)
    assert.deepEqual((await opinions())[0], [null, true, null])

    const page = await get(`/movies/${itemId}`, cookie)
    assert.match(page.body, /Watched 2 times/)
    assert.match(page.body, /Remove this time/)

    const forget = await post(`/interactions/${interactionId}/times/latest`, { _method: 'DELETE' }, cookie)
    assert.equal(forget.status, 303)
    assert.deepEqual(await times(), [FIRST])

    assert.match((await get(`/movies/${itemId}`, cookie)).body, /Log a rewatch/)

    const bad = await post(`/interactions/${interactionId}/times/nope`, { _method: 'DELETE' }, cookie)
    assert.equal(bad.status, 404)
  })
})
