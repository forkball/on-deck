import type { Handle } from 'remix/component'

import type { Consumption, ConsumptionKey } from '../../data/consumptions.ts'
import type { MediaItem, UserMediaInteraction } from '../../data/schema.ts'
import { MEDIA_TYPE_UI, mediaTypeUiFor, type ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { withReturnTo, withSearchParams } from '../back-link.ts'
import { TimePanel } from './consumption-times.tsx'
import { MediaLogForm } from './media-log-form.tsx'

// The log's id on a title's page, which its Save button names.
export function logFormId(mediaType: ActiveMediaType, item: MediaItem): string {
  return `edit-${mediaType}-form-${item.id}`
}

// The title's page with the log's edit modal on one time through.
export function timeHref(item: MediaItem, from: string | undefined, key: ConsumptionKey): string {
  const showHref = mediaTypeUiFor(item.type).hrefs.show(item.id)
  return withSearchParams(from ? withReturnTo(showHref, from) : showHref, { time: String(key) })
}

export interface LogTimePanelProps {
  mediaType: ActiveMediaType
  item: MediaItem
  interaction: UserMediaInteraction
  times: Consumption[]
  selected: ConsumptionKey | null
  from?: string
}

// What LOG_TIME_FRAME holds: the time `?time=` names, the latest's being the
// log's own form. Saving returns to the page without `?time=`.
export function LogTimePanel(handle: Handle<LogTimePanelProps>) {
  return () => {
    const { mediaType, item, interaction, times, selected, from } = handle.props
    const showHref = MEDIA_TYPE_UI[mediaType].hrefs.show(item.id)
    const returnTo = from ? withReturnTo(showHref, from) : showHref

    return (
      <TimePanel
        interactionId={interaction.id}
        times={times}
        selected={selected}
        returnTo={returnTo}
        timeHref={(key) => timeHref(item, from, key)}
        latestForm={(removeLatest) => (
          <MediaLogForm
            mediaType={mediaType}
            interaction={interaction}
            action={routes.interactions.update.href({ interactionId: String(interaction.id) })}
            formId={logFormId(mediaType, item)}
            returnTo={returnTo}
          >
            {removeLatest}
          </MediaLogForm>
        )}
      />
    )
  }
}
