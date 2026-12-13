import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { hashPassword } from '../app/actions/auth/password.ts'
import { db, pool } from '../app/data/db.ts'
import { setUserAdmin } from '../app/data/users.ts'
import { get, logIn, post } from './support/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, type TestUser } from './support/db.ts'

// Admins making and unmaking admins, through the real router — and the admin
// area as a whole being invisible to everyone else.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('the admin area and its admins', { skip: skipWithoutDatabase }, () => {
  const PASSWORD = 'correct-horse-battery'

  let admin: TestUser
  let member: TestUser
  let adminCookie: string
  let memberCookie: string

  async function isAdmin(user: TestUser): Promise<boolean> {
    const { rows } = await pool.query<{ is_admin: boolean }>('select is_admin from users where id = $1', [
      user.id,
    ])
    return rows[0].is_admin
  }

  before(async () => {
    const hash = await hashPassword(PASSWORD)
    admin = await insertUser('admins-admin', hash)
    member = await insertUser('admins-member', hash)
    await setUserAdmin(db, admin.id, true)
    adminCookie = await logIn(admin.email, PASSWORD)
    memberCookie = await logIn(member.email, PASSWORD)
  })

  // Each test starts from the same two people: one admin, one plain member.
  beforeEach(async () => {
    await setUserAdmin(db, admin.id, true)
    await setUserAdmin(db, member.id, false)
  })

  after(async () => {
    await deleteUsers([admin.id, member.id])
    await pool.end()
  })

  it('does not exist for a member who is not an admin', async () => {
    for (const path of ['/admin', '/admin/admins', '/admin/credits', '/admin/flags']) {
      assert.equal((await get(path, memberCookie)).status, 404, path)
    }
    assert.equal((await post('/admin/admins', { identifier: member.displayName }, memberCookie)).status, 404)
    assert.equal(await isAdmin(member), false)
  })

  it('links to the area from the nav for an admin, and only for them', async () => {
    assert.match((await get('/notifications', adminCookie)).body, /href="\/admin"/)
    assert.doesNotMatch((await get('/notifications', memberCookie)).body, /href="\/admin"/)
  })

  it('links to settings from the profile rather than the nav', async () => {
    assert.match((await get('/profile', memberCookie)).body, /href="\/profile\/edit"/)
    assert.doesNotMatch((await get('/notifications', memberCookie)).body, /href="\/profile\/edit"/)
  })

  it('opens on every admin page', async () => {
    const index = await get('/admin', adminCookie)
    assert.equal(index.status, 200)
    for (const href of ['/admin/flags', '/admin/admins', '/admin/credits']) {
      assert.match(index.body, new RegExp(`href="${href}"`))
    }
  })

  it('says so when nobody has that name', async () => {
    const response = await post('/admin/admins', { identifier: 'nobody-by-this-name' }, adminCookie)
    assert.equal(response.status, 303)
    assert.match(response.location ?? '', /error=/)
  })

  // In force on the very next request: the session reloads the user row.
  it('makes a member an admin, who can then reach the area', async () => {
    const granted = await post('/admin/admins', { identifier: member.email }, adminCookie)
    assert.equal(granted.status, 303)
    assert.match(granted.location ?? '', /notice=/)
    assert.equal(await isAdmin(member), true)

    assert.equal((await get('/admin', memberCookie)).status, 200)
    assert.match((await get('/admin/admins', adminCookie)).body, new RegExp(member.displayName))
  })

  it('takes it away again', async () => {
    await setUserAdmin(db, member.id, true)
    assert.equal((await get('/admin', memberCookie)).status, 200)
    const revoked = await post(`/admin/admins/${member.id}`, { _method: 'DELETE' }, adminCookie)
    assert.equal(revoked.status, 303)
    assert.equal(await isAdmin(member), false)
    assert.equal((await get('/admin', memberCookie)).status, 404)
  })

  // Otherwise the last admin could leave nobody able to use the page.
  it('refuses an admin revoking themselves', async () => {
    const response = await post(`/admin/admins/${admin.id}`, { _method: 'DELETE' }, adminCookie)
    assert.equal(response.status, 303)
    assert.match(response.location ?? '', /error=/)
    assert.equal(await isAdmin(admin), true)
  })
})
