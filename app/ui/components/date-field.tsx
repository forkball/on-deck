import type { Handle } from 'remix/component'

import { Field } from '../shared/field.tsx'
import { TextInput } from '../shared/form-controls.tsx'
import { dayInputValue } from './dates.ts'

// The day a time through happened, wherever one is logged or edited. Sent as
// `date` and read with parseDayInput; left empty, the form keeps whatever date
// it had, or none.
export function DateField(handle: Handle<{ label: string; defaultValue: number | null }>) {
  return () => (
    <Field label={handle.props.label}>
      <TextInput
        type="date"
        name="date"
        defaultValue={dayInputValue(handle.props.defaultValue)}
        // Tomorrow, as parseDayInput allows: today in the viewer's zone can
        // already be tomorrow in UTC.
        max={dayInputValue(Date.now() + 86_400_000)}
      />
    </Field>
  )
}
