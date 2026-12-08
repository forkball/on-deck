import { sessionCookie } from '../../app/middleware/session.ts'

// A session cookie as Remix before 3.4 wrote it: the session itself, signed,
// with no expiry wrapped around it. For the Cookie header of a test request.
export async function legacySessionCookie(auth: { userId: number; version: number }): Promise<string> {
  const session = JSON.stringify({ i: 'legacy-session', d: [{ auth }, {}] })
  return (await sessionCookie.serialize(session)).split(';')[0]!
}
