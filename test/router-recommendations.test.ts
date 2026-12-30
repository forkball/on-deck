import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { followUser } from '../app/data/follows.ts'
import { recordLuckyDraw, recordRunAgainstDailyLimit } from '../app/data/recommendations/dailyLimit.ts'
import { get, loginAs, post } from './support/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, type TestUser } from './support/db.ts'

// Who a run may be built from. The friend picker only offers people you follow,
// but the ids arrive in the form body, so a hand-built request can name anyone —
// a private account included. Both run actions have to drop those ids, and only
// a request proves the check is wired into each of them.
//
// Nobody here has anything logged, so a request that gets past the friend check
// stops at "has no movies logged" and names who it would have included. That is
// how these tell a friend kept from a friend dropped without starting a run.
describe('friends in a run', { skip: skipWithoutDatabase, concurrency: true }, () => {
  let friend: TestUser
  let stranger: TestUser
  let userIds: number[] = []
  let cookie: string

  before(async () => {
    const login = await loginAs('router-runs')
    const me = login.user
    cookie = login.cookie
    friend = await insertUser('router-runs-friend')
    stranger = await insertUser('router-runs-stranger')
    userIds = [me.id, friend.id, stranger.id]
    await followUser(db, me.id, friend.id)
  })

  after(async () => {
    await deleteUsers(userIds)
    await pool.end()
  })

  for (const path of ['/recommendations/shortlist', '/recommendations/lucky']) {
    describe(path, () => {
      it('refuses a group of nobody but someone you do not follow', async () => {
        const response = await post(
          path,
          [
            ['mode', 'group'],
            ['friend_ids', String(stranger.id)],
          ],
          cookie,
        )
        assert.equal(response.status, 400)
        assert.match(response.body, /Tick at least one friend/)
        assert.ok(!response.body.includes(stranger.displayName), 'the stranger should not be named')
      })

      it('keeps the friend you follow and drops the stranger beside them', async () => {
        const response = await post(
          path,
          [
            ['mode', 'group'],
            ['friend_ids', String(friend.id)],
            ['friend_ids', String(stranger.id)],
          ],
          cookie,
        )
        assert.equal(response.status, 400)
        assert.ok(response.body.includes(friend.displayName), 'the friend should be in the run')
        assert.ok(!response.body.includes(stranger.displayName), 'the stranger should not be')
      })
    })
  }

  it('refuses a second lucky draw after one that failed', async () => {
    const drawer = await loginAs('router-lucky-spent')
    userIds.push(drawer.user.id)
    await recordLuckyDraw(db, drawer.user.id)

    const response = await post('/recommendations/lucky', {}, drawer.cookie)
    assert.equal(response.status, 429)
    assert.equal(response.body.match(/used today.{1,6}s lucky draw/g)?.length, 1)
  })

  it('offers each way to get a recommendation, and says when one is used up', async () => {
    const reader = await loginAs('router-choices')
    userIds.push(reader.user.id)

    const fresh = await get('/recommendations', reader.cookie)
    assert.equal(fresh.status, 200)
    for (const path of ['shortlist', 'lucky', 'rankings']) {
      assert.ok(fresh.body.includes(`href="/recommendations/${path}"`), `no link to ${path}`)
      assert.equal((await get(`/recommendations/${path}`, reader.cookie)).status, 200)
    }
    assert.doesNotMatch(fresh.body, /frees up/)

    await recordRunAgainstDailyLimit(db, reader.user.id, 3)
    await recordLuckyDraw(db, reader.user.id)
    const spent = await get('/recommendations', reader.cookie)
    assert.equal(spent.body.match(/The next one frees up/g)?.length, 3)
    for (const path of ['shortlist', 'rankings']) {
      assert.match((await get(`/recommendations/${path}`, reader.cookie)).body, /The next one frees up/)
    }
  })
})
