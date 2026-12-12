import assert from 'node:assert/strict'

import { hashPassword } from '../../app/actions/auth/password.ts'
import { router } from '../../app/router.ts'
import { sessionCookie } from '../../app/middleware/session.ts'
import { insertUser, type TestUser } from './db.ts'

// Drives the real router in process: the same middleware stack, controllers and
// route map server.ts serves, minus the socket. `router.fetch` is what the
// request listener calls, so a test that goes through here exercises everything
// an HTTP request would except node's parsing of the wire bytes.
//
// NODE_ENV=test is what makes this importable without SESSION_SECRET — see
// app/middleware/session.ts.

export const ORIGIN = 'http://router.test'

export interface RouterResponse {
  status: number
  headers: Headers
  body: string
  // Left as written rather than resolved against ORIGIN, since whether a
  // redirect stays same-origin is usually the thing under test.
  location: string | null
}

async function toRouterResponse(response: Response): Promise<RouterResponse> {
  return {
    status: response.status,
    headers: response.headers,
    body: await response.text(),
    location: response.headers.get('location'),
  }
}

// A session cookie (from sessionCookieFrom) makes it a signed-in request, as
// with post below. `extra` adds headers, such as the `X-Remix-Target` a named
// frame's request carries.
export async function get(
  path: string,
  cookie?: string,
  extra: Record<string, string> = {},
): Promise<RouterResponse> {
  const headers: Record<string, string> = { ...extra }
  if (cookie) headers.cookie = cookie
  return toRouterResponse(await router.fetch(new Request(new URL(path, ORIGIN), { headers })))
}

// Posts a form the way a browser would, so the form-data middleware sees the
// content type it expects. Pass a string to send something malformed on purpose,
// and pairs rather than a record to repeat a field the way checkboxes do. A
// session cookie (from sessionCookieFrom) makes it a signed-in post.
export async function post(
  path: string,
  body: Record<string, string> | [string, string][] | string,
  cookie?: string,
): Promise<RouterResponse> {
  const encoded = typeof body === 'string' ? body : new URLSearchParams(body).toString()
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' }
  if (cookie) headers.cookie = cookie
  const response = await router.fetch(
    new Request(new URL(path, ORIGIN), { method: 'POST', headers, body: encoded }),
  )
  return toRouterResponse(response)
}

// A multipart POST, which is the only way to put a non-string value in a field.
// Passing a File where a route expects text is the shape of malformed input a
// urlencoded body cannot express.
export async function postMultipart(path: string, body: FormData): Promise<RouterResponse> {
  return toRouterResponse(await router.fetch(new Request(new URL(path, ORIGIN), { method: 'POST', body })))
}

// The session cookie off a response, in the form a following request sends it
// back. Reads the name off the cookie itself: spelled here instead, renaming it
// would leave this returning null forever and every assertion passing vacuously.
export function sessionCookieFrom(response: RouterResponse): string | null {
  const prefix = `${sessionCookie.name}=`
  const setCookie = response.headers.getSetCookie().find((value) => value.startsWith(prefix))
  return setCookie ? setCookie.split(';')[0]! : null
}

// Logs in through the login form and answers the session cookie, failing the
// test if no session started.
export async function logIn(identifier: string, password: string): Promise<string> {
  const cookie = sessionCookieFrom(await post('/auth/login', { identifier, password }))
  assert.ok(cookie, 'expected the login to start a session')
  return cookie
}

// The password every test user that logs in is given.
export const TEST_PASSWORD = 'correct-horse-battery'

// A user who can log in with TEST_PASSWORD, for a test that drives the login
// form itself. Most tests want loginAs.
export async function insertLoginUser(tag: string): Promise<TestUser> {
  return insertUser(tag, await hashPassword(TEST_PASSWORD))
}

// A new user already signed in: the user and the session cookie to send with
// their requests.
export async function loginAs(tag: string): Promise<{ user: TestUser; cookie: string }> {
  const user = await insertLoginUser(tag)
  return { user, cookie: await logIn(user.email, TEST_PASSWORD) }
}
