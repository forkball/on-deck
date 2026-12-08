import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { hashPassword } from '../app/actions/auth/password.ts'
import { PROFILE_TABS_FRAME } from '../app/actions/profile/page.tsx'
import { pool } from '../app/data/db.ts'
import { get, post, sessionCookieFrom } from './support/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase } from './support/db.ts'

// Your profile's tabs load one at a time: the page holds a frame of the tab
// its URL names, and the other tabs are links that load theirs into it. What
// keeps that working without JavaScript is that the page renders the frame's
// content itself, so these check both answers the one URL gives.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('profile tabs', { skip: skipWithoutDatabase, concurrency: true }, () => {
  const PASSWORD = 'correct-horse-battery'
  const userIds: number[] = []
  let cookie: string

  before(async () => {
    const user = await insertUser('router-profile-tabs', await hashPassword(PASSWORD))
    userIds.push(user.id)
    cookie = sessionCookieFrom(await post('/auth/login', { identifier: user.email, password: PASSWORD }))!
  })

  after(async () => {
    await deleteUsers(userIds)
    await pool.end()
  })

  it('renders only the tab the URL names, with the rest as links into the frame', async () => {
    const response = await get('/profile?tab=book', cookie)
    assert.equal(response.status, 200)
    assert.match(response.body, /<html/)
    assert.deepEqual(
      [...response.body.matchAll(/class="panel-(\w+)"/g)].map((match) => match[1]),
      ['books'],
    )
    assert.match(
      response.body,
      new RegExp(`href="/profile\\?tab=movie"[^>]*data-rmx-target="${PROFILE_TABS_FRAME}"`),
    )
  })

  it('answers the frame with the tabs alone', async () => {
    const response = await get('/profile?tab=titles', cookie, { 'X-Remix-Target': PROFILE_TABS_FRAME })
    assert.equal(response.status, 200)
    assert.doesNotMatch(response.body, /<html|<nav/)
    assert.deepEqual(
      [...response.body.matchAll(/class="panel-(\w+)"/g)].map((match) => match[1]),
      ['titles'],
    )
  })
})
