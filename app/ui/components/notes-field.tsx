import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { routes } from '../../routes.ts'
import { Field, hintStyle } from '../shared/field.tsx'
import { Link, Textarea } from '../shared/form-controls.tsx'

// The note field, wherever something is logged — four places now, which is why
// the control and the line under it live together rather than being spelled out
// at each one. It sits in ui/components because none of those four owns it (see
// AGENTS.md) and it reaches `routes`, which ui/shared may not.
//
// The hint is a sibling of Field rather than its `hint` prop: that slot renders
// inside the <label>, and a <label> may hold no interactive content besides its
// own control, so the link would be invalid there and clicking it would also
// focus the textarea. The wrapper is what keeps that structural choice from
// showing — every caller stacks these fields in a flex column with a gap, and
// without it the gap would land between the field and its own description
// instead of above the pair.
//
// Deliberately not conditional on the reader's own `profile_use_notes`: making
// it so would thread that flag through all four surfaces, and the wording is
// true whether notes are on or off. The bio field carries the opposite hint —
// see profile/edit — and until now the field that does reach a model was the one
// saying nothing.
export function NotesField(handle: Handle<{ defaultValue?: string | null }>) {
  return () => (
    <div>
      <Field label="Notes">
        <Textarea
          name="notes"
          rows={3}
          defaultValue={handle.props.defaultValue ?? ''}
          placeholder="What did you think?"
        />
      </Field>
      {/* hintStyle's 4px reads as a normal field's label-to-control gap once this
          sits under a textarea, whose own line-height already pushes the last
          line of text away from the border below it — closer here reads as
          "attached to this field" rather than "starting a new one". */}
      <p mix={[hintStyle, css({ marginTop: '1px' })]}>
        Notes feed your taste profile unless you've turned them off in{' '}
        <Link href={routes.profile.edit.index.href()}>settings</Link>.
      </p>
    </div>
  )
}
