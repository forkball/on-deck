import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { NewPasswordFields } from '../../../ui/components/new-password-fields.tsx'
import { Button, ButtonLink } from '../../../ui/shared/form-controls.tsx'

export interface ResetPasswordPageProps {
  // Null when the link can't be used — malformed, unknown, used or expired,
  // which the page doesn't tell apart: none of them can be fixed but by
  // asking for a new one.
  token: string | null
  errors?: Record<string, string>
}

export function ResetPasswordPage(handle: Handle<ResetPasswordPageProps>) {
  return () => {
    const { token, errors } = handle.props

    if (!token) {
      return (
        <Page heading="That link has expired" width="narrow" chrome="auth">
          <p>Reset links work once and expire after an hour. Ask for a new one and use the latest email.</p>
          <ButtonLink href={routes.auth.forgot.index.href()}>Send a new link</ButtonLink>
        </Page>
      )
    }

    return (
      <Page heading="Choose a new password" width="narrow" chrome="auth">
        <form
          method="post"
          action={routes.auth.reset.action.href()}
          mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
        >
          <input type="hidden" name="token" value={token} />
          <NewPasswordFields errors={errors} />
          <Button type="submit" variant="primary">
            Set password and log in
          </Button>
        </form>
      </Page>
    )
  }
}
