import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'

import { loadCreditTallies } from '../../data/profileTitles/unlocks.ts'
import { loadRunMetrics } from '../../data/recommendations/metrics.ts'
import { displayLabel } from '../../data/users.ts'
import { routes } from '../../routes.ts'
import { AdminCreditsPage } from './credits-page.tsx'
import { AdminIndexPage } from './index-page.tsx'
import { AdminMetricsPage } from './metrics-page.tsx'
import { adminMiddleware } from './require-admin.ts'

export default createController(routes.admin, {
  middleware: [...adminMiddleware],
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

    async metrics(context) {
      const { recent, earlier } = await loadRunMetrics(context.get(Database))
      return context.render(
        <AdminMetricsPage
          recent={recent}
          earlier={earlier}
          displayName={displayLabel(context.get(Auth).identity)}
        />,
      )
    },
  },
})
