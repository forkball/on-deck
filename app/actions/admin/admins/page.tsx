import type { Handle } from 'remix/component'

import type { User } from '../../../data/schema.ts'
import { displayLabel } from '../../../data/users.ts'
import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Button } from '../../../ui/shared/form-controls.tsx'
import { adminFormStyle, adminLeadStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { DeleteForm } from '../delete-form.tsx'
import { MemberField } from '../member-field.tsx'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

export interface AdminAdminsPageProps {
  admins: User[]
  // The admin looking, who has no revoke button: taking it from yourself is
  // refused, so there is always someone left to use this page.
  viewerId: number
  outcome: OutcomeMessages
  displayName: string
}

export function AdminAdminsPage(handle: Handle<AdminAdminsPageProps>) {
  return () => {
    const { admins, viewerId, outcome, displayName } = handle.props

    return (
      <Page
        heading="Admins"
        displayName={displayName}
        back={{ href: routes.admin.index.href(), label: '← Admin' }}
      >
        <OutcomeToast outcome={outcome} />
        <p mix={adminLeadStyle}>
          An admin can see these pages, change feature flags, rematch catalog entries, and has no daily
          recommendation cap. It takes effect on their next page load.
        </p>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th>Admin</th>
              <th class="count">
                <span class="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {admins.map((admin) => (
              <tr key={admin.id}>
                <td>
                  {displayLabel(admin)}
                  {admin.id === viewerId && ' (you)'}
                </td>
                <td class="count">
                  {admin.id !== viewerId && (
                    <DeleteForm
                      action={routes.admin.admins.revoke.href({ userId: String(admin.id) })}
                      label="Revoke"
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <section mix={adminSectionStyle}>
          <h2>Make someone an admin</h2>
          <form method="post" action={routes.admin.admins.grant.href()} mix={adminFormStyle}>
            <MemberField />
            <div>
              <Button type="submit">Make admin</Button>
            </div>
          </form>
        </section>
      </Page>
    )
  }
}
