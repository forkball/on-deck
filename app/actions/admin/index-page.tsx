import type { Handle } from 'remix/component'

import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { Link } from '../../ui/shared/form-controls.tsx'
import { adminRowNoteStyle, adminTableStyle } from './admin-styles.ts'

// Every admin page, each with a line on what it is for. A table of links rather
// than a menu: there are few enough that each can say what it does.
const SECTIONS = [
  {
    href: routes.admin.flags.index.href(),
    label: 'Feature flags',
    note: 'Roll a feature out to a share of members, switch members on or off for it.',
  },
  {
    href: routes.admin.admins.index.href(),
    label: 'Admins',
    note: 'Who is an admin, and making someone one or taking it away.',
  },
  {
    href: routes.admin.credits.href(),
    label: 'Credits',
    note: 'How many members hold and wear each profile credit.',
  },
  {
    href: routes.admin.metrics.href(),
    label: 'Run metrics',
    note: 'How long recommendation runs take, and which calls to Claude they needed.',
  },
  {
    href: routes.admin.compare.index.href(),
    label: 'Compare prompts',
    note: 'Judge picks and answers made from your own log, to find what makes them better.',
  },
]

export function AdminIndexPage(handle: Handle<{ displayName: string }>) {
  return () => (
    <Page heading="Admin" displayName={handle.props.displayName}>
      <table mix={adminTableStyle}>
        <tbody>
          {SECTIONS.map((section) => (
            <tr key={section.href}>
              <td>
                <Link href={section.href}>
                  <strong>{section.label}</strong>
                </Link>
                <span mix={adminRowNoteStyle}>{section.note}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  )
}
