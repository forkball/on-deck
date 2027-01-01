import type { Handle } from 'remix/component'

import type { UserMediaInteraction } from '../../data/schema.ts'
import type { ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { PencilIcon } from './trigger-icons.tsx'
import { MediaLogForm } from './media-log-form.tsx'
import { Modal } from './modal.tsx'

export interface MediaLogEditModalProps {
  interaction: UserMediaInteraction
  title: string
  returnTo: string
  // Drives the status verbs — "Want to read" for a book, "Want to watch"
  // for a film. Without it every row defaulted to watch verbs.
  mediaType: ActiveMediaType
}

// The "Edit" modal on a logged row — shared by the profile page and its
// paginated "see more" view, both of which render the same watched-list rows.
export function MediaLogEditModal(handle: Handle<MediaLogEditModalProps>) {
  return () => {
    const { interaction, title, returnTo, mediaType } = handle.props

    return (
      <Modal
        id={`edit-log-${interaction.id}`}
        triggerLabel="Edit log"
        triggerIcon={<PencilIcon />}
        title={title}
      >
        <MediaLogForm
          mediaType={mediaType}
          interaction={interaction}
          action={routes.interactions.update.href({ interactionId: String(interaction.id) })}
          formId={`edit-log-form-${interaction.id}`}
          returnTo={returnTo}
        />
      </Modal>
    )
  }
}
