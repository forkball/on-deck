import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import {
  buildSteamLoginUrl,
  fetchSteamPersona,
  verifySteamCallback,
} from '../../../../data/imports/steamApi.ts'
import { users, type User } from '../../../../data/schema.ts'
import { requireAuth } from '../../../../middleware/auth.ts'
import { routes } from '../../../../routes.ts'
import { PROFILE_TABS } from '../../edit/page.tsx'
import { externalOrigin } from './request-origin.ts'

// Every outcome lands back on the Connections tab, with what happened.
function connectionsHref(outcome: { steamError?: 1 | 'taken'; steamConnected?: 1 } = {}): string {
  return routes.profile.edit.index.href(null, { searchParams: { tab: PROFILE_TABS.connections, ...outcome } })
}

// Not an app login — this only records which Steam account to read a library
// from.
export default createController(routes.profile.steam, {
  middleware: [requireAuth<User>()],
  actions: {
    connect(context) {
      // Steam requires `realm` and `return_to` to agree with each other and
      // with where the browser actually is — including the scheme, which
      // behind Fly's TLS proxy only the forwarded header knows.
      const origin = externalOrigin(context.url, context.request.headers)
      return redirect(buildSteamLoginUrl(origin, `${origin}${routes.profile.steam.callback.href()}`), 303)
    },

    async callback(context) {
      const auth = context.get(Auth)

      // Every parameter here came back through the browser and is therefore
      // attacker-supplied. verifySteamCallback hands them to Steam to
      // confirm it signed them; anything forged or replayed returns null.
      const steamId = await verifySteamCallback(context.url.searchParams)
      if (!steamId) {
        return redirect(connectionsHref({ steamError: 1 }), 303)
      }

      const db = context.get(Database)

      // The unique index means a second account can't claim the same
      // library; surface that rather than letting the write throw.
      const existing = await db.findOne(users, { where: { steam_id: steamId } })
      if (existing && existing.id !== auth.identity.id) {
        return redirect(connectionsHref({ steamError: 'taken' }), 303)
      }

      // Fetched here because this is the one moment Steam is already being
      // talked to and the answer is certainly fresh. Null when it fails, which
      // costs the label and not the link.
      const persona = await fetchSteamPersona(steamId)

      await db.update(users, auth.identity.id, { steam_id: steamId, steam_persona: persona ?? undefined })
      return redirect(connectionsHref({ steamConnected: 1 }), 303)
    },

    async disconnect(context) {
      const auth = context.get(Auth)

      const db = context.get(Database)
      // `undefined` writes NULL here rather than skipping the field —
      // verified against the database, and the same thing updateUserBio
      // relies on. The column type won't accept a literal null.
      await db.update(users, auth.identity.id, { steam_id: undefined, steam_persona: undefined })
      return redirect(connectionsHref(), 303)
    },
  },
})
