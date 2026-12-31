import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { followUser } from '../app/data/follows.ts'
import { logInteraction } from '../app/data/mediaItems.ts'
import { MAX_RANKINGS_PER_USER, saveRanking } from '../app/data/rankings/rankings.ts'
import { getJob } from '../app/data/recommendations/jobs.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp, type TestUser } from './support/db.ts'
import { get, loginAs, post } from './support/router.ts'

describe('the ranking pages', { skip: skipWithoutDatabase }, () => {
  let me: TestUser
  let cookie: string
  let friend: TestUser
  let stranger: TestUser
  const itemIds: number[] = []
  const titles: string[] = []

  before(async () => {
    const login = await loginAs('rankings')
    me = login.user
    cookie = login.cookie
    friend = await insertUser('rankings-friend')
    stranger = await insertUser('rankings-stranger')
    await followUser(db, me.id, friend.id)
    await followUser(db, friend.id, me.id)

    for (const name of ['Heat', 'Ronin', 'Sneakers']) {
      const externalId = `rank-${uniqueStamp()}`
      const { rows } = await pool.query<{ id: number }>(
        `insert into media_items (type, external_source, external_id, title, metadata, created_at)
         values ('movie', 'tmdb', $1, $2, '{}'::jsonb, $3) returning id`,
        [externalId, name, Date.now()],
      )
      itemIds.push(rows[0].id)
      titles.push(`movie:${externalId}`)
    }
  })

  beforeEach(async () => {
    await pool.query('delete from recommendation_jobs where user_id = $1', [me.id])
  })

  after(async () => {
    await pool.query('delete from recommendation_jobs where user_id = $1', [me.id])
    await deleteUsers([me.id, friend.id, stranger.id])
    await pool.query('delete from media_items where id = any($1)', [itemIds])
    await pool.end()
  })

  const send = (extra: [string, string][], listed = titles) =>
    post('/recommendations/rankings', [...listed.map((t): [string, string] => ['item', t]), ...extra], cookie)

  it('refuses a list nobody could be judged on, keeping what was sent', async () => {
    const response = await send([['mode', 'self']])
    assert.equal(response.status, 400)
    assert.match(response.body, /you have nothing logged/)
    assert.match(response.body, /Sneakers/)
  })

  it('refuses one title, more than ten, and a stranger', async () => {
    assert.equal((await send([['mode', 'self']], titles.slice(0, 1))).status, 400)
    const eleven = Array.from({ length: 11 }, (_, i) => `movie:none-${i}`)
    assert.equal((await send([['mode', 'self']], eleven)).status, 400)
    const withStranger = await send([
      ['mode', 'group'],
      ['friend_ids', String(stranger.id)],
    ])
    assert.equal(withStranger.status, 400)
    assert.match(withStranger.body, /Tick at least one friend/)
  })

  it('queues a list to rank for the group', async () => {
    await logInteraction(db, me.id, itemIds[2], { status: 'consumed', rating: 4 })
    await logInteraction(db, friend.id, itemIds[0], { status: 'not_interested' })
    await logInteraction(db, friend.id, itemIds[2], { status: 'consumed', rating: 4 })

    const response = await send([
      ['mode', 'group'],
      ['friend_ids', String(friend.id)],
    ])
    assert.equal(response.status, 303)
    const jobId = response.location!.split('/').at(-1)!
    const job = await getJob(db, jobId, me.id)
    assert.equal(job?.ranking, true)
    assert.equal(job?.memberCount, 2)
    assert.deepEqual(job?.phases, ['profiles', 'ranking'])

    const waiting = await get(response.location!, cookie)
    assert.match(waiting.body, /Ranking your list/)
  })

  it("isn't there for someone who wasn't in it, and keeps only the latest", async () => {
    const save = (userId: number) =>
      saveRanking(db, {
        userId,
        memberIds: [userId],
        entries: [{ mediaItemId: itemIds[0], score: 50, memberScores: { [userId]: 50 }, reason: 'Fine.' }],
      })
    const mine = await get(`/recommendations/rankings/${await save(me.id)}`, cookie)
    assert.match(mine.body, /Ranked for you/)
    assert.match((await get('/recommendations/rankings', cookie)).body, /Past lists/)

    const theirs = await save(stranger.id)
    assert.equal((await get(`/recommendations/rankings/${theirs}`, cookie)).status, 404)

    for (let i = 0; i < MAX_RANKINGS_PER_USER; i++) await save(stranger.id)
    const { rows } = await pool.query<{ id: number }>('select id from list_rankings where user_id = $1', [
      stranger.id,
    ])
    assert.equal(rows.length, MAX_RANKINGS_PER_USER)
    assert.ok(!rows.some((row) => row.id === theirs))
  })
})
