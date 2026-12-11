import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'

import { users, type User } from '../../../data/schema.ts'
import { displayLabel, findUserByIdentifier, listAdmins, setUserAdmin } from '../../../data/users.ts'
import { requireAuth } from '../../../middleware/auth.ts'
import { routes } from '../../../routes.ts'
import { notFound, parseIdParam } from '../../route-params.ts'
import { memberFieldSchema, noSuchMember } from '../member-field.tsx'
import { outcomeFrom, redirectWithOutcome } from '../outcome.tsx'
import { requireAdmin } from '../require-admin.ts'
import { AdminAdminsPage } from './page.tsx'

const grantSchema = f.object({ identifier: memberFieldSchema })

// Admins making and unmaking admins. scripts/set-admin.ts remains the way the
// first one is made.
export default createController(routes.admin.admins, {
  middleware: [requireAuth<User>(), requireAdmin],
  actions: {
    async index(context) {
      const identity = context.get(Auth).identity
      return context.render(
        <AdminAdminsPage
          admins={await listAdmins(context.get(Database))}
          viewerId={identity.id}
          outcome={outcomeFrom(context.url)}
          displayName={displayLabel(identity)}
        />,
      )
    },

    async grant(context) {
      const parsed = s.parseSafe(grantSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })

      const db = context.get(Database)
      const index = routes.admin.admins.index.href()
      const user = await findUserByIdentifier(db, parsed.value.identifier)
      if (!user) return redirectWithOutcome(index, { error: noSuchMember(parsed.value.identifier) })
      if (user.is_admin)
        return redirectWithOutcome(index, { notice: `${displayLabel(user)} is already an admin.` })

      await setUserAdmin(db, user.id, true)
      return redirectWithOutcome(index, { notice: `${displayLabel(user)} is now an admin.` })
    },

    async revoke(context) {
      const userId = parseIdParam(context.params.userId)
      if (userId === null) return notFound()

      const index = routes.admin.admins.index.href()
      // Refused rather than allowed with a warning: an admin who revokes
      // themselves can't take it back, and the last one would leave nobody
      // able to use this page.
      if (userId === context.get(Auth).identity.id) {
        return redirectWithOutcome(index, { error: "You can't revoke your own admin — ask another admin." })
      }

      const db = context.get(Database)
      const user = await db.find(users, userId)
      if (!user) return notFound()

      await setUserAdmin(db, userId, false)
      return redirectWithOutcome(index, { notice: `${displayLabel(user)} is no longer an admin.` })
    },
  },
})
