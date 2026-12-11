import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'

import { loadCreditTallies } from '../../data/profileTitles/unlocks.ts'
import type { User } from '../../data/schema.ts'
import { displayLabel } from '../../data/users.ts'
import { requireAuth } from '../../middleware/auth.ts'
import { routes } from '../../routes.ts'
import { AdminCreditsPage } from './credits-page.tsx'
import { AdminIndexPage } from './index-page.tsx'
import { requireAdmin } from './require-admin.ts'

export default createController(routes.admin, {
  middleware: [requireAuth<User>(), requireAdmin],
  actions: {
    index(context) {
      return context.render(<AdminIndexPage displayName={displayLabel(context.get(Auth).identity)} />)
    },

    async credits(context) {
      const auth = context.get(Auth)
      return context.render(
        <AdminCreditsPage
          tallies={await loadCreditTallies(context.get(Database))}
          displayName={displayLabel(auth.identity)}
        />,
      )
    },
  },
})
