import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { createCookieSessionStorage } from 'remix/session-storage/cookie'

import { sessionCookie, upgradeLegacySessionCookieHeader } from '../app/middleware/session.ts'
import { legacySessionCookie } from './support/session.ts'

describe('upgradeLegacySessionCookieHeader', () => {
  it('wraps a pre-3.4 session cookie with an expiry, keeping the session', async () => {
    const header = `theme=dark; ${await legacySessionCookie({ userId: 7, version: 2 })}`
    const upgraded = await upgradeLegacySessionCookieHeader(header)
    assert.ok(upgraded)
    assert.ok(upgraded.startsWith('theme=dark; session='), upgraded)

    const { value, expires } = JSON.parse((await sessionCookie.parse(upgraded)) as string)
    assert.ok(expires > Date.now() + 29 * 24 * 60 * 60 * 1000, 'a full 30 days')
    const session = await createCookieSessionStorage().read(value)
    assert.deepEqual(session.get('auth'), { userId: 7, version: 2 })
  })

  it('leaves a cookie already in the new form alone', async () => {
    const legacy = await upgradeLegacySessionCookieHeader(
      await legacySessionCookie({ userId: 7, version: 0 }),
    )
    assert.equal(await upgradeLegacySessionCookieHeader(legacy), null)
  })

  it('leaves a cookie it cannot verify alone', async () => {
    const forged = (await legacySessionCookie({ userId: 7, version: 0 })).replace(/.$/, (c) =>
      c === 'A' ? 'B' : 'A',
    )
    assert.equal(await upgradeLegacySessionCookieHeader(forged), null)
  })

  it('has nothing to do without a session cookie', async () => {
    assert.equal(await upgradeLegacySessionCookieHeader(null), null)
    assert.equal(await upgradeLegacySessionCookieHeader('theme=dark'), null)
  })
})
