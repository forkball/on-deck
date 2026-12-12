import type { Handle } from 'remix/component'

import { PASSWORD_MIN_LENGTH } from '../../actions/auth/password.ts'
import { Field } from '../shared/field.tsx'
import { TextInput } from '../shared/form-controls.tsx'

export interface NewPasswordFieldsProps {
  errors?: Record<string, string>
}

// The pair of boxes where a password is chosen — the profile form and a reset
// link — named for the fields checkNewPassword reports its errors under.
// Rendered as siblings, so the form's own layout spaces them.
export function NewPasswordFields(handle: Handle<NewPasswordFieldsProps>) {
  return () => {
    const { errors } = handle.props

    return (
      <>
        <Field
          label="New password"
          error={errors?.new_password}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
        >
          <TextInput
            type="password"
            name="new_password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            autocomplete="new-password"
          />
        </Field>
        {/* Asked for twice because the input is masked, so a typo can't be
            proofread — and a typo here would lock the account out. */}
        <Field label="Confirm new password" error={errors?.confirm_password}>
          <TextInput type="password" name="confirm_password" required autocomplete="new-password" />
        </Field>
      </>
    )
  }
}
