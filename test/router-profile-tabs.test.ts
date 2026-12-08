import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { hashPassword } from '../app/actions/auth/password.ts'
import { PROFILE_TABS_FRAME } from '../app/actions/profile/page.tsx'
import { pool } from '../app/data/db.ts'
import { get, post, sessionCookieFrom } from './support/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase } from './support/db.ts'

// Your profile's tabs load one at a time: the page holds a frame of the tab
// its URL names, and the other tabs are links that load theirs into it. What
// The page is sent with a spinner in the frame's place and the tabs stream in
// after it, in the same response; these check what the one URL answers to the
// page, to the frame, and to a browser that can't fill a frame.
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
    // Twice: the spinner's panel under the tab bar, then the list streamed in
    // to replace it. No other tab's.
    assert.deepEqual(
      [...new Set([...response.body.matchAll(/class="panel-(\w+)"/g)].map((match) => match[1]))],
      ['books'],
    )
    assert.match(
      response.body,
      new RegExp(`href="/profile\\?tab=movie"[^>]*data-rmx-target="${PROFILE_TABS_FRAME}"`),
    )
  })

  // Without JavaScript the spinner would never give way, so it offers the
  // page that waits for the tabs, and that page keeps waiting tab to tab.
  it('offers a page that waits for the tabs, for a browser without JavaScript', async () => {
    const page = await get('/profile?tab=book', cookie)
    assert.match(page.body, /role="status"/)
    assert.match(page.body, /<noscript>.*href="\/profile\?tab=book&amp;wait=1"/s)

    const waited = await get('/profile?tab=book&wait=1', cookie)
    assert.doesNotMatch(waited.body, /role="status"/)
    assert.match(waited.body, /href="\/profile\?tab=movie&amp;wait=1"/)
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
