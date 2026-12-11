import { Auth } from 'remix/middleware/auth'
import type { Middleware } from 'remix/router'

import type { User } from '../../data/schema.ts'

// The admin area's gate, for every action under it: 404 to anyone signed in who
// isn't an admin, so to them the area doesn't exist, rather than a 403 saying
// there is something here they may not see. Listed after requireAuth, so
// someone not signed in at all gets the login redirect.
//
// Typed loosely, like requireFeature, because a standalone middleware
// carries none of the identity type requireAuth gives the actions — and read
// defensively, so a gate that can't identify the caller closes rather than throws.
export const requireAdmin: Middleware = async (context, next) => {
  const auth = context.get(Auth) as { identity?: User } | undefined
  return auth?.identity?.is_admin ? next() : new Response('Not Found', { status: 404 })
}
