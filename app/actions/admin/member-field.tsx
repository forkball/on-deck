import type { Handle } from 'remix/component'
import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'

import { Field } from '../../ui/shared/field.tsx'
import { TextInput } from '../../ui/shared/form-controls.tsx'

// The one way an admin form names a member: a username or an email, matched the
// way login matches them (findUserByIdentifier). Used to switch a member for a
// flag and to make someone an admin.

export const MEMBER_FIELD = 'identifier'

export const memberFieldSchema = f.field(s.defaulted(s.string(), ''), { name: MEMBER_FIELD })

export function MemberField(handle: Handle<{ label?: string }>) {
  return () => (
    <Field label={handle.props.label ?? 'Member'} hint="A username or an email address.">
      <TextInput name={MEMBER_FIELD} required autoComplete="off" />
    </Field>
  )
}

export function noSuchMember(identifier: string): string {
  return `Nobody has the username or email “${identifier.trim()}”.`
}
