import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { Auth } from 'remix/middleware/auth'

import controller, { describeSync } from '../app/actions/profile/letterboxd/controller.tsx'
import { db, pool } from '../app/data/db.ts'
import { assignFlag } from '../app/data/featureFlags/flags.ts'
import type { User } from '../app/data/schema.ts'
import { deleteUsers, insertUser, skipWithoutDatabase } from './support/db.ts'

// The connect routes are gated by the letterboxd_feed_sync flag, and the gate
// only works if it runs behind requireAuth. That is an ordering, which nothing
// but a test notices when it changes, so this drives the controller's real
// middleware list rather than the gate on its own.
const REACHED = new Response('reached the action', { status: 200 })

function dispatch(chain: readonly unknown[], context: unknown, index: number): Promise<Response> {
  if (index >= chain.length) return Promise.resolve(REACHED)
  const middleware = chain[index] as (c: unknown, next: () => Promise<Response>) => Promise<Response>
  return middleware(context, () => dispatch(chain, context, index + 1))
}

// Only what the middlewares actually touch: the auth state loadAuth() puts on
// every request, the `set` requireAuth uses to narrow it, and the url its login
// redirect is built from.
async function runGate(identity: User | null): Promise<Response> {
  const values = new Map<unknown, unknown>([
    [Auth, identity ? { ok: true, identity, method: 'session' } : { ok: false }],
  ])

  const context = {
    get: (key: unknown) => values.get(key),
    set: (key: unknown, value: unknown) => values.set(key, value),
    url: new URL('http://localhost/profile/letterboxd/connect'),
  }

  return dispatch(controller.middleware ?? [], context, 0)
}

// A database because the flag is read from one. Each member is switched by
// hand, which wins over whatever the rollout stands at in this database.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('the Letterboxd connect routes', { skip: skipWithoutDatabase }, () => {
  let switchedOn: User
  let switchedOff: User

  before(async () => {
    const on = await insertUser('gate-on')
    const off = await insertUser('gate-off')
    await assignFlag(db, 'letterboxd_feed_sync', on.id, true)
    await assignFlag(db, 'letterboxd_feed_sync', off.id, false)
    switchedOn = { id: on.id } as User
    switchedOff = { id: off.id } as User
  })

  after(async () => {
    await deleteUsers([switchedOn.id, switchedOff.id])
    await pool.end()
  })

  it('sends an anonymous visitor to log in rather than answering 404', async () => {
    const response = await runGate(null)

    // The whole point of the ordering: reached first, the gate would 404
    // someone who is simply not signed in yet.
    assert.equal(response.status, 303)
    assert.match(response.headers.get('location') ?? '', /\/auth\/login/)
  })

  it('is closed to a member the flag is off for', async () => {
    const response = await runGate(switchedOff)

    // 404, not 403: a gated feature shouldn't advertise that it exists.
    assert.equal(response.status, 404)
  })

  it('is open to a member the flag is on for', async () => {
    const response = await runGate(switchedOn)

    assert.equal(response, REACHED)
  })
})

// What Sync now puts on the page. The counts are the point: someone presses
// this because they want to know whether the feed carries an entry, and a
// number that moves between two presses is the only thing that answers that.
describe('what a manual sync reports', () => {
  it('counts the entries it read', () => {
    assert.equal(
      describeSync({ carried: 47, logged: 47, unresolved: 0, deleted: 0 }),
      'Read 47 diary entries from Letterboxd.',
    )
  })

  it('names removals rather than leaving them to be noticed', () => {
    assert.equal(
      describeSync({ carried: 46, logged: 46, unresolved: 0, deleted: 2 }),
      'Read 46 diary entries from Letterboxd. Removed 2 films your diary no longer lists.',
    )
  })

  // An entry the catalog can't place is a film that will never show up here,
  // and this count is the only sign of it.
  it('admits what it could not match', () => {
    assert.equal(
      describeSync({ carried: 48, logged: 45, unresolved: 3, deleted: 1 }),
      "Read 45 diary entries from Letterboxd. Removed 1 film your diary no longer lists. 3 entries couldn't be matched to a film.",
    )
  })

  it('reads as one of each rather than 1 films', () => {
    assert.equal(
      describeSync({ carried: 2, logged: 1, unresolved: 1, deleted: 1 }),
      "Read 1 diary entry from Letterboxd. Removed 1 film your diary no longer lists. 1 entry couldn't be matched to a film.",
    )
  })

  // A diary of nothing but lists, or a name that isn't publishing yet. Saying
  // "0 entries" invites the reading that something broke on our side.
  it('explains an empty feed instead of counting it', () => {
    assert.match(
      describeSync({ carried: 0, logged: 0, unresolved: 0, deleted: 0 }),
      /isn't publishing any diary entries/,
    )
  })

  // The ordinary state of a fresh connection to a busy diary: fifty entries in
  // the feed, none of them written since the member connected. Reporting that
  // as a silent Letterboxd was both wrong and the first thing they saw.
  it('separates a quiet diary from an empty one', () => {
    assert.equal(
      describeSync({ carried: 50, logged: 0, unresolved: 0, deleted: 0 }),
      'Read your feed — nothing new since you connected.',
    )
  })
})
