import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { Auth } from 'remix/middleware/auth'

import { db, pool } from '../app/data/db.ts'
import type { FeatureFlagKey } from '../app/data/featureFlags/catalog.ts'
import { assignFlag } from '../app/data/featureFlags/flags.ts'
import type { User } from '../app/data/schema.ts'
import { requireAuth } from '../app/middleware/auth.ts'
import { requireFeature } from '../app/middleware/requireFeature.ts'
import { deleteUsers, insertUser, skipWithoutDatabase } from './support/db.ts'

// The gate a flagged controller lists, in the order it is documented to go:
// after requireAuth. That is an ordering, which nothing but a test notices when
// it changes, so this runs the pair as a controller would.
//
// Under a key made up per run and cast past the catalog, which may be empty: the
// gate takes any key it is handed, and a real flag's state is shared with every
// other test file running against this database.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
const KEY = `test_gate_${Date.now()}_${Math.random().toString(36).slice(2, 8)}` as FeatureFlagKey
const REACHED = new Response('reached the action', { status: 200 })
const CHAIN = [requireAuth<User>(), requireFeature(KEY)]

function dispatch(chain: readonly unknown[], context: unknown, index: number): Promise<Response> {
  if (index >= chain.length) return Promise.resolve(REACHED)
  const middleware = chain[index] as (c: unknown, next: () => Promise<Response>) => Promise<Response>
  return middleware(context, () => dispatch(chain, context, index + 1))
}

// Only what the middlewares touch: the auth state loadAuth() puts on every
// request, the `set` requireAuth narrows it with, and the url its login
// redirect is built from.
async function runGate(identity: User | null): Promise<Response> {
  const values = new Map<unknown, unknown>([
    [Auth, identity ? { ok: true, identity, method: 'session' } : { ok: false }],
  ])

  const context = {
    get: (key: unknown) => values.get(key),
    set: (key: unknown, value: unknown) => values.set(key, value),
    url: new URL('http://localhost/somewhere/flagged'),
  }

  return dispatch(CHAIN, context, 0)
}

describe('requireFeature', { skip: skipWithoutDatabase }, () => {
  let switchedOn: User
  let switchedOff: User

  before(async () => {
    const on = await insertUser('gate-on')
    const off = await insertUser('gate-off')
    await assignFlag(db, KEY, on.id, true)
    await assignFlag(db, KEY, off.id, false)
    switchedOn = { id: on.id } as User
    switchedOff = { id: off.id } as User
  })

  after(async () => {
    await pool.query('delete from feature_flags where key = $1', [KEY])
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

    // 404, not 403: a feature that is off shouldn't advertise that it exists.
    assert.equal(response.status, 404)
  })

  it('is open to a member the flag is on for', async () => {
    assert.equal(await runGate(switchedOn), REACHED)
  })
})
