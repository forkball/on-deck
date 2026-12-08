import { createCookie } from 'remix/cookie'
import type { Middleware } from 'remix/router'
import { createCookieSessionStorage } from 'remix/session-storage/cookie'

const sessionSecret = process.env.SESSION_SECRET
if (!sessionSecret && process.env.NODE_ENV !== 'test') {
  throw new Error('SESSION_SECRET is required')
}

export const sessionCookie = createCookie('session', {
  secrets: [sessionSecret ?? 'test-only-secret'],
  httpOnly: true,
  sameSite: 'Lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 2592000, // 30 days
  path: '/',
})

// Session data lives entirely in the signed cookie — no
// server-side store to keep in sync, which is what makes this correct on more
// than one machine. Anything disk-backed is visible to only one of them.
export const sessionStorage = createCookieSessionStorage()

// Remix 3.4 began wrapping the session in the cookie with its expiry —
// `{ value, expires }` — and starts a fresh session for a cookie without one,
// which is every cookie issued before the upgrade: deploying it would have
// logged every member out at once. This wraps such a cookie before session()
// reads it, with a full 30 days from now, so it reads as it did before.
//
// Only a cookie our own secret signed gets this far (parse() checks the
// signature), so nothing is trusted that wasn't already. The browser keeps the
// old cookie, and its own 30-day Max-Age from the last login, until the session
// is next written — at which point it is issued in the new form.
//
// Delete after 2027-01-08, once every cookie from before the upgrade has
// expired.
export function upgradeLegacySessionCookie(): Middleware {
  return async (context, next) => {
    const upgraded = await upgradeLegacySessionCookieHeader(context.headers.get('Cookie'))
    if (upgraded != null) context.headers.set('Cookie', upgraded)
    return next()
  }
}

// The Cookie header with a pre-upgrade session cookie wrapped, or null when
// there is nothing to change: no session cookie, a bad signature, or one
// already in the new form.
export async function upgradeLegacySessionCookieHeader(header: string | null): Promise<string | null> {
  if (!header) return null
  const value: unknown = await sessionCookie.parse(header)
  if (typeof value !== 'string' || isWrapped(value)) return null

  const wrapped = JSON.stringify({ value, expires: Date.now() + (sessionCookie.maxAge ?? 0) * 1000 })
  // serialize() gives a Set-Cookie line; the pair before the first `;` is what
  // a Cookie header carries.
  const pair = (await sessionCookie.serialize(wrapped)).split(';')[0]!
  const prefix = `${sessionCookie.name}=`
  return header
    .split(/;\s*/)
    .map((part) => (part.startsWith(prefix) ? pair : part))
    .join('; ')
}

function isWrapped(value: string): boolean {
  try {
    const data: unknown = JSON.parse(value)
    return typeof data === 'object' && data !== null && 'value' in data && 'expires' in data
  } catch {
    return false
  }
}
