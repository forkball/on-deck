import type { Middleware } from 'remix/router'

import { db } from '../data/db.ts'
import type { FeatureFlagKey } from '../data/featureFlags/catalog.ts'
import { isFeatureEnabled } from '../data/featureFlags/flags.ts'
import { signedInUser } from './auth.ts'

// Closes a controller's routes to everyone the flag is off for. Hiding a form
// isn't enough on its own: its routes stay mapped, so a POST would still reach
// a feature the flag is meant to have closed. 404 rather than 403, because a
// feature that is off shouldn't advertise that it exists.
//
// List it after requireAuth, not before. loadAuth() populates Auth for every
// request, so either order sees it — but an anonymous request has no identity,
// and this would answer 404 to someone who simply isn't signed in yet. Behind
// requireAuth they get the login redirect instead, and only a signed-in member
// is ever judged on the flag.
export function requireFeature(key: FeatureFlagKey): Middleware {
  return async (context, next) => {
    // The app's own `db`, as loadAuth reads it, since an untyped middleware
    // can't name Database's type.
    const user = signedInUser(context)
    const enabled = user != null && (await isFeatureEnabled(db, key, user))

    return enabled ? next() : new Response('Not Found', { status: 404 })
  }
}
