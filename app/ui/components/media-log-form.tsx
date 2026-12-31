import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { UserMediaInteraction } from '../../data/schema.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { FrameForm } from '../../browser/frame-form.tsx'
import { Field } from '../shared/field.tsx'
import { Button } from '../shared/form-controls.tsx'
import { DateField } from './date-field.tsx'
import { NotesField } from './notes-field.tsx'
import { StarRatingInput } from './star-rating.tsx'
import { StatusSelect } from './status-select.tsx'

export interface MediaLogFormProps {
  mediaType: ActiveMediaType
  // Null for a title not logged yet: the form creates the log, and has nothing
  // to delete.
  interaction: UserMediaInteraction | null
  action: string
  // Unique on the page: the Save button sits outside the form and names it.
  formId: string
  returnTo: string
  // Under the buttons: the latest time's "Remove this time", when there are
  // several.
  children?: RemixNode
}

// The log's own form — status, rating, note and the day it was finished —
// wherever a log is created or edited.
export function MediaLogForm(handle: Handle<MediaLogFormProps>) {
  return () => {
    const { mediaType, interaction, action, formId, returnTo, children } = handle.props
    const verbs = MEDIA_TYPE_UI[mediaType].statusVerbs

    return (
      <>
        <form
          id={formId}
          method="post"
          action={action}
          mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
        >
          {interaction && <input type="hidden" name="_method" value="PUT" />}
          <input type="hidden" name="return_to" value={returnTo} />
          <Field label="Status">
            <StatusSelect
              mediaType={mediaType}
              name="status"
              defaultValue={interaction?.status ?? 'want_to_consume'}
            />
          </Field>
          <div class="watched-only-fields" mix={css({ flexDirection: 'column', gap: '12px' })}>
            <div>
              <p mix={css({ margin: '0 0 4px' })}>Rating</p>
              <StarRatingInput
                name="rating"
                idPrefix={`rating-${formId}`}
                defaultValue={interaction?.rating ?? null}
                disliked={interaction?.disliked ?? null}
              />
            </div>
            <NotesField defaultValue={interaction?.notes} />
            {/* Today for a new log. An existing one with no date stays
                without one unless a day is picked. */}
            <DateField
              label={`${verbs.done} on`}
              defaultValue={interaction ? (interaction.consumed_at ?? null) : Date.now()}
            />
          </div>
          <FrameForm />
        </form>
        {/* Destructive action on the left, confirming action on the right, so
            the button under the cursor after filling the form is the one that
            saves. `marginLeft: auto` rather than space-between: with nothing
            logged there is no delete, and Save has to stay right either way. */}
        <div mix={css({ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' })}>
          {interaction && (
            <form
              method="post"
              action={routes.interactions.destroy.href({ interactionId: String(interaction.id) })}
            >
              <input type="hidden" name="_method" value="DELETE" />
              <input type="hidden" name="return_to" value={returnTo} />
              <Button type="submit" variant="danger">
                Delete log
              </Button>
              <FrameForm />
            </form>
          )}
          <Button type="submit" variant="primary" form={formId} mix={css({ marginLeft: 'auto' })}>
            Save
          </Button>
        </div>
        {children}
      </>
    )
  }
}
