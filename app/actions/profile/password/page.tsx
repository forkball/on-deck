import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { PasswordConfirmModal } from '../../../ui/components/password-confirm-modal.tsx'
import { NewPasswordFields } from '../../../ui/components/new-password-fields.tsx'
import { Button } from '../../../ui/shared/form-controls.tsx'

export interface ProfilePasswordPageProps {
  errors?: Record<string, string>
  // Set once the new password is acceptable and only the confirmation is
  // outstanding, so the modal comes back open.
  confirming?: boolean
  displayName: string
}

export function ProfilePasswordPage(handle: Handle<ProfilePasswordPageProps>) {
  return () => {
    const { errors, confirming, displayName } = handle.props

    return (
      // This page is only reached from the edit form, and since it lost its
      // Cancel button the back link is the only way back out.
      <Page
        heading="Change password"
        back={{ href: routes.profile.edit.index.href(), label: '← Back to edit profile' }}
        displayName={displayName}
      >
        <form
          method="post"
          action={routes.profile.password.update.href()}
          mix={css({ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '480px' })}
        >
          <input type="hidden" name="_method" value="PUT" />
          <NewPasswordFields errors={errors} />
          {/* No guarded fields: on this form every save needs the current
                password, so the modal opens on any submit. */}
          <PasswordConfirmModal
            action="change your password"
            error={errors?.current_password}
            defaultOpen={confirming}
          />
          <div mix={css({ display: 'flex', alignItems: 'center', gap: '16px' })}>
            <Button type="submit" variant="primary">
              Change password
            </Button>
          </div>
        </form>
      </Page>
    )
  }
}
