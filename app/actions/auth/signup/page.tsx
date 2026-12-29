import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { USERNAME_HINT, USERNAME_MAX_LENGTH } from '../../../data/users.ts'
import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Field } from '../../../ui/shared/field.tsx'
import { Button, Link, TextInput } from '../../../ui/shared/form-controls.tsx'
import { PASSWORD_MIN_LENGTH } from '../password.ts'

export interface SignupPageProps {
  // Keyed by field name, so each message lands under the input it's about.
  errors?: Record<string, string>
  values?: Record<string, string>
}

export function SignupPage(handle: Handle<SignupPageProps>) {
  return () => {
    const { errors, values } = handle.props

    return (
      <Page heading="Create an account" width="narrow" chrome="auth">
        <p mix={css({ margin: '0 0 20px', color: 'var(--soft)', fontSize: '15px' })}>
          Start your shelf across movies, TV, books and games.
        </p>
        <form
          method="post"
          action={routes.auth.signup.action.href()}
          mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
        >
          <Field label="Email" error={errors?.email}>
            <TextInput type="email" name="email" required defaultValue={values?.email ?? ''} />
          </Field>
          <Field label={`Password (min ${PASSWORD_MIN_LENGTH} characters)`} error={errors?.password}>
            <TextInput type="password" name="password" required minLength={PASSWORD_MIN_LENGTH} />
          </Field>
          <Field label="Username" error={errors?.display_name} hint={USERNAME_HINT}>
            <TextInput
              name="display_name"
              required
              maxLength={USERNAME_MAX_LENGTH}
              defaultValue={values?.display_name ?? ''}
            />
          </Field>
          <Button type="submit" variant="primary">
            Create account
          </Button>
        </form>
        <p>
          Already have an account? <Link href={routes.auth.login.index.href()}>Log in</Link>
        </p>
      </Page>
    )
  }
}
