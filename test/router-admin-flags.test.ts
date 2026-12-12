import assert from 'node:assert/strict'
import { after, afterEach, before, describe, it } from 'node:test'

import { hashPassword } from '../app/actions/auth/password.ts'
import { db, pool } from '../app/data/db.ts'
import { setUserAdmin } from '../app/data/users.ts'
import { FEATURE_FLAG_KEYS, type FeatureFlagKey } from '../app/data/featureFlags/catalog.ts'
import {
  assignFlag,
  isFeatureEnabled,
  loadFlagRollout,
  setRolloutPercent,
} from '../app/data/featureFlags/flags.ts'
import { get, logIn, post } from './support/router.ts'
import {
  deleteTestFlags,
  deleteUsers,
  insertUser,
  skipWithoutDatabase,
  uniqueStamp,
  type TestUser,
} from './support/db.ts'

// The admin flag pages through the real router: who may reach them, how a
// retired flag is listed, and that each form on a live flag does what it
// says to the state a gated feature then reads.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('the admin flag pages', { skip: skipWithoutDatabase }, () => {
  const PASSWORD = 'correct-horse-battery'

  let admin: TestUser
  let member: TestUser
  let target: TestUser
  let adminCookie: string
  let memberCookie: string

  before(async () => {
    const hash = await hashPassword(PASSWORD)
    admin = await insertUser('flags-admin', hash)
    member = await insertUser('flags-member', hash)
    target = await insertUser('flags-target')
    await setUserAdmin(db, admin.id, true)
    adminCookie = await logIn(admin.email, PASSWORD)
    memberCookie = await logIn(member.email, PASSWORD)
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

  // 404 rather than 403, forms included: to anyone else the area isn't there.
  it('does not exist for a member who is not an admin', async () => {
    assert.equal((await get('/admin/flags', memberCookie)).status, 404)
    assert.equal((await post('/admin/flags/anything/rollout', { percent: '5' }, memberCookie)).status, 404)
  })

  it('answers 404 for a flag the catalog does not define', async () => {
    assert.equal((await get('/admin/flags/no_such_flag', adminCookie)).status, 404)
    assert.equal((await post('/admin/flags/no_such_flag/rollout', { percent: '5' }, adminCookie)).status, 404)
  })

  // A key made up per run stands in for a flag that was defined once and has
  // since been taken out of the catalog.
  describe('a retired flag', () => {
    const RETIRED = `retired_${uniqueStamp()}` as FeatureFlagKey

    after(async () => {
      await deleteTestFlags(RETIRED)
    })

    it('lists a retired flag with what it still holds, and no way to clear it', async () => {
      await setRolloutPercent(db, RETIRED, 40)
      await assignFlag(db, RETIRED, target.id, true)

      const listed = await get('/admin/flags', adminCookie)
      assert.equal(listed.status, 200)
      assert.match(listed.body, /Retired/)
      assert.match(listed.body, new RegExp(RETIRED))
      assert.match(listed.body, /Deleted by the first deploy after/)
      assert.doesNotMatch(listed.body, new RegExp(`action="/admin/flags/${RETIRED}"`))
    })
  })

  // Only runs while the catalog defines a flag, since the forms take only
  // catalog keys; with nothing behind a flag there is nothing for them to act
  // on. Everything here is a hand assignment for this file's own members,
  // except the rollout case, which puts the percentage back as it found it.
  const KEY = FEATURE_FLAG_KEYS[0]
  describe('a live flag', { skip: KEY ? false : 'the catalog defines no flags' }, () => {
    const flag = `/admin/flags/${KEY}`

    // Whatever a test assigned to the target goes, pass or fail, so none
    // starts from another's leftovers.
    afterEach(async () => {
      await pool.query('delete from feature_flag_users where flag_key = $1 and user_id = $2', [
        KEY,
        target.id,
      ])
    })

    it('is listed and opens', async () => {
      assert.match((await get('/admin/flags', adminCookie)).body, new RegExp(`href="${flag}"`))
      assert.equal((await get(flag, adminCookie)).status, 200)
    })

    it('sets the rollout, and refuses a percentage it cannot give', async () => {
      const original = await loadFlagRollout(db, KEY!)
      const next = original === 37 ? 38 : 37

      try {
        const saved = await post(`${flag}/rollout`, { percent: String(next) }, adminCookie)
        assert.equal(saved.status, 303)
        assert.match(saved.location ?? '', /notice=/)
        assert.match((await get(flag, adminCookie)).body, new RegExp(`value="${next}"`))

        const refused = await post(`${flag}/rollout`, { percent: '150' }, adminCookie)
        assert.equal(refused.status, 303)
        assert.match(refused.location ?? '', /error=/)
      } finally {
        await setRolloutPercent(db, KEY!, original)
      }
    })

    it('switches a member on and off by username or email, and back to the rollout', async () => {
      const on = await post(
        `${flag}/assignments`,
        { identifier: target.displayName, enabled: 'on' },
        adminCookie,
      )
      assert.equal(on.status, 303)
      assert.equal(await isFeatureEnabled(db, KEY!, target), true)
      assert.match((await get(flag, adminCookie)).body, new RegExp(target.displayName))

      const off = await post(`${flag}/assignments`, { identifier: target.email, enabled: 'off' }, adminCookie)
      assert.equal(off.status, 303)
      assert.equal(await isFeatureEnabled(db, KEY!, target), false)

      const removed = await post(`${flag}/assignments/${target.id}`, { _method: 'DELETE' }, adminCookie)
      assert.equal(removed.status, 303)
      const { rows } = await pool.query(
        'select 1 from feature_flag_users where flag_key = $1 and user_id = $2',
        [KEY, target.id],
      )
      assert.equal(rows.length, 0)
    })

    it('says so when nobody has that name', async () => {
      const response = await post(
        `${flag}/assignments`,
        { identifier: 'nobody-by-this-name', enabled: 'on' },
        adminCookie,
      )
      assert.equal(response.status, 303)
      assert.match(response.location ?? '', /error=/)
    })

    it('refuses a switch that is neither on nor off', async () => {
      const response = await post(
        `${flag}/assignments`,
        { identifier: target.displayName, enabled: 'maybe' },
        adminCookie,
      )
      assert.equal(response.status, 400)
    })
  })
})
