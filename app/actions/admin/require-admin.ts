import type { Middleware } from 'remix/router'

import type { User } from '../../data/schema.ts'
import { requireAuth, signedInUser } from '../../middleware/auth.ts'
import { notFound } from '../route-params.ts'

// The admin area's gate, for every action under it: 404 to anyone signed in who
// isn't an admin, so to them the area doesn't exist, rather than a 403 saying
// there is something here they may not see. Listed after requireAuth, so
// someone not signed in at all gets the login redirect.
export const requireAdmin: Middleware = async (context, next) =>
  signedInUser(context)?.is_admin ? next() : notFound()

// What every controller under /admin lists, in that order.
export const adminMiddleware = [requireAuth<User>(), requireAdmin] as const
