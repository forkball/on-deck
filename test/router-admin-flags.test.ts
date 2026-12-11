import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { hashPassword } from '../app/actions/auth/password.ts'
import { db, pool } from '../app/data/db.ts'
import { isFeatureEnabled, setRolloutPercent } from '../app/data/featureFlags/flags.ts'
import { get, post, sessionCookieFrom } from './support/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, type TestUser } from './support/db.ts'

// The admin flag pages through the real router: who may reach them, and that
// each form does what it says to the state a gated feature then reads.
//
// Against the one flag the catalog defines, since the routes take only catalog
// keys. Every change here is a hand assignment for this file's own members,
// except the rollout case, which puts the percentage back as it found it.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('the admin flag pages', { skip: skipWithoutDatabase }, () => {
  const PASSWORD = 'correct-horse-battery'
  const KEY = 'letterboxd_feed_sync'
  const FLAG = `/admin/flags/${KEY}`

  let admin: TestUser
  let member: TestUser
  let target: TestUser
  let adminCookie: string
  let memberCookie: string

  async function logIn(user: TestUser): Promise<string> {
    const response = await post('/auth/login', { identifier: user.email, password: PASSWORD })
    const cookie = sessionCookieFrom(response)
    assert.ok(cookie, 'expected the login to start a session')
    return cookie
  }

  before(async () => {
    const hash = await hashPassword(PASSWORD)
    admin = await insertUser('flags-admin', hash)
    member = await insertUser('flags-member', hash)
    target = await insertUser('flags-target')
    await pool.query('update users set is_admin = true where id = $1', [admin.id])
    adminCookie = await logIn(admin)
    memberCookie = await logIn(member)
  })

  after(async () => {
    await deleteUsers([admin.id, member.id, target.id])
    await pool.end()
  })

  it('sends someone not signed in to log in', async () => {
    const response = await get('/admin/flags')
    assert.equal(response.status, 303)
    assert.match(response.location ?? '', /\/auth\/login/)
  })

  it('refuses a member who is not an admin, forms included', async () => {
    assert.equal((await get('/admin/flags', memberCookie)).status, 403)
    assert.equal((await get(FLAG, memberCookie)).status, 403)
    assert.equal((await post(`${FLAG}/rollout`, { percent: '100' }, memberCookie)).status, 403)
    assert.equal(
      (await post(`${FLAG}/assignments`, { identifier: member.displayName, enabled: 'on' }, memberCookie))
        .status,
      403,
    )
  })

  it('lists every flag the catalog defines', async () => {
    const response = await get('/admin/flags', adminCookie)
    assert.equal(response.status, 200)
    assert.match(response.body, /Letterboxd diary sync/)
    assert.match(response.body, new RegExp(`href="${FLAG}"`))
  })

  it('answers 404 for a flag the catalog does not define', async () => {
    assert.equal((await get('/admin/flags/no_such_flag', adminCookie)).status, 404)
    assert.equal((await post('/admin/flags/no_such_flag/rollout', { percent: '5' }, adminCookie)).status, 404)
  })

  it('sets the rollout, and refuses a percentage it cannot give', async () => {
    const { rows } = await pool.query<{ rollout_percent: number }>(
      'select rollout_percent from feature_flags where key = $1',
      [KEY],
    )
    const original = rows[0]?.rollout_percent ?? 0
    const next = original === 37 ? 38 : 37

    try {
      const saved = await post(`${FLAG}/rollout`, { percent: String(next) }, adminCookie)
      assert.equal(saved.status, 303)
      assert.match(saved.location ?? '', /notice=/)

      const page = await get(FLAG, adminCookie)
      assert.match(page.body, new RegExp(`value="${next}"`))

      const refused = await post(`${FLAG}/rollout`, { percent: '150' }, adminCookie)
      assert.equal(refused.status, 303)
      assert.match(refused.location ?? '', /error=/)
    } finally {
      await setRolloutPercent(db, KEY, original)
    }
  })

  it('switches a member on and off by username or email, and back to the rollout', async () => {
    const on = await post(
      `${FLAG}/assignments`,
      { identifier: target.displayName, enabled: 'on' },
      adminCookie,
    )
    assert.equal(on.status, 303)
    assert.equal(await isFeatureEnabled(db, KEY, target), true)
    assert.match((await get(FLAG, adminCookie)).body, new RegExp(target.displayName))

    const off = await post(`${FLAG}/assignments`, { identifier: target.email, enabled: 'off' }, adminCookie)
    assert.equal(off.status, 303)
    assert.equal(await isFeatureEnabled(db, KEY, target), false)

    const removed = await post(`${FLAG}/assignments/${target.id}`, { _method: 'DELETE' }, adminCookie)
    assert.equal(removed.status, 303)
    const { rows } = await pool.query(
      'select 1 from feature_flag_users where flag_key = $1 and user_id = $2',
      [KEY, target.id],
    )
    assert.equal(rows.length, 0)
  })

  it('says so when nobody has that name', async () => {
    const response = await post(
      `${FLAG}/assignments`,
      { identifier: 'nobody-by-this-name', enabled: 'on' },
      adminCookie,
    )
    assert.equal(response.status, 303)
    assert.match(response.location ?? '', /error=/)
  })

  it('refuses a switch that is neither on nor off', async () => {
    const response = await post(
      `${FLAG}/assignments`,
      { identifier: target.displayName, enabled: 'maybe' },
      adminCookie,
    )
    assert.equal(response.status, 400)
  })
})
