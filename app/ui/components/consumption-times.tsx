import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { Consumption, TimeOpinion } from '../../data/consumptions.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { FrameForm } from '../../browser/frame-form.tsx'
import { Button } from '../shared/form-controls.tsx'
import { formatDay } from './dates.ts'
import { Modal } from './modal.tsx'
import { NotesField } from './notes-field.tsx'
import { StarRatingInput } from './star-rating.tsx'
import { Tabs } from './tabs.tsx'

// "Watched 3 times", for a log row with earlier times through behind it.
export function timesThrough(done: string, count: number): string {
  return `${done} ${count} times`
}

export interface ConsumptionTimesProps {
  interactionId: number
  // Newest first, as listConsumptions gives them.
  times: Consumption[]
  mediaType: ActiveMediaType
  title: string
  returnTo: string
}

// Under the log on a title's page: how many times through, and the form that
// logs another. Each time's own rating and note are in the log's edit modal,
// one tab per time (TimeTabs), so the page shows only the latest's.
export function ConsumptionTimes(handle: Handle<ConsumptionTimesProps>) {
  return () => {
    const { interactionId, times, mediaType, title, returnTo } = handle.props
    const [latest] = times
    if (!latest) return null
    const verbs = MEDIA_TYPE_UI[mediaType].statusVerbs
    const id = String(interactionId)
    const againFormId = `again-form-${id}`

    return (
      <div mix={css({ marginTop: '8px', fontSize: '14px' })}>
        {times.length > 1 && (
          <p mix={css({ margin: '0 0 8px', color: 'var(--soft)' })}>
            {timesThrough(verbs.done, times.length)}
          </p>
        )}
        {/* The stars start where the latest left them, so a rewatch that
            changes nothing about the rating is one tap. The note starts
            empty: it is about this time through. */}
        <Modal id={`again-${id}`} triggerLabel={`Log a ${verbs.repeat}`} title={`${title} · ${verbs.repeat}`}>
          <form
            id={againFormId}
            method="post"
            action={routes.interactions.again.href({ interactionId: id })}
            mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
          >
            <input type="hidden" name="return_to" value={returnTo} />
            <OpinionFields
              idPrefix={`again-${id}`}
              opinion={{ rating: latest.rating, disliked: latest.disliked, notes: null }}
            />
            <FrameForm />
          </form>
          <div mix={css({ display: 'flex', marginTop: '12px' })}>
            <Button type="submit" variant="primary" form={againFormId} mix={css({ marginLeft: 'auto' })}>
              Save
            </Button>
          </div>
        </Modal>
      </div>
    )
  }
}

export interface TimeTabsProps {
  interactionId: number
  times: Consumption[]
  returnTo: string
  // The latest time's panel: the log's own form, which the page owns since it
  // also edits the status.
  latestPanel: RemixNode
}

// The log's edit modal with a tab per time through, opening on the latest.
// Each earlier tab edits that time's rating and note, or removes it.
export function TimeTabs(handle: Handle<TimeTabsProps>) {
  return () => {
    const { interactionId, times, returnTo, latestPanel } = handle.props
    const id = String(interactionId)

    return (
      <Tabs
        idPrefix={`times-${id}`}
        tabs={times.map((time) => ({
          // Tab ids go into selectors, so an earlier time's numeric id is prefixed.
          id: time.key === 'latest' ? 'latest' : `t${time.key}`,
          label: formatDay(time.at),
          panel: (
            <div mix={css({ paddingTop: '12px' })}>
              {time.key === 'latest' ? (
                <>
                  {latestPanel}
                  <RemoveTimeForm interactionId={id} timeId="latest" returnTo={returnTo} variant="link" />
                </>
              ) : (
                <EarlierTimeForm interactionId={id} time={time} returnTo={returnTo} />
              )}
            </div>
          ),
        }))}
      />
    )
  }
}

interface EarlierTimeFormProps {
  interactionId: string
  time: Consumption
  returnTo: string
}

function EarlierTimeForm(handle: Handle<EarlierTimeFormProps>) {
  return () => {
    const { interactionId, time, returnTo } = handle.props
    const timeId = String(time.key)
    const formId = `time-form-${interactionId}-${timeId}`

    return (
      <>
        <form
          id={formId}
          method="post"
          action={routes.interactions.updateTime.href({ interactionId, timeId })}
          mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
        >
          <input type="hidden" name="_method" value="PUT" />
          <input type="hidden" name="return_to" value={returnTo} />
          <OpinionFields idPrefix={`time-${interactionId}-${timeId}`} opinion={time} earlier />
          <FrameForm />
        </form>
        {/* Remove left, save right — see media-log-edit-modal.tsx. */}
        <div mix={css({ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' })}>
          <RemoveTimeForm
            interactionId={interactionId}
            timeId={timeId}
            returnTo={returnTo}
            variant="danger"
          />
          <Button type="submit" variant="primary" form={formId} mix={css({ marginLeft: 'auto' })}>
            Save
          </Button>
        </div>
      </>
    )
  }
}

// A link on the latest tab, whose red button is the log's own Delete; a
// button on an earlier one, where it is the only destructive action.
function RemoveTimeForm(
  handle: Handle<{ interactionId: string; timeId: string; returnTo: string; variant: 'link' | 'danger' }>,
) {
  return () => {
    const { interactionId, timeId, returnTo, variant } = handle.props
    return (
      <form
        method="post"
        action={routes.interactions.forgetTime.href({ interactionId, timeId })}
        mix={variant === 'link' ? css({ marginTop: '12px', fontSize: '14px' }) : undefined}
      >
        <input type="hidden" name="_method" value="DELETE" />
        <input type="hidden" name="return_to" value={returnTo} />
        <Button type="submit" variant={variant}>
          Remove this time
        </Button>
        <FrameForm />
      </form>
    )
  }
}

function OpinionFields(handle: Handle<{ idPrefix: string; opinion: TimeOpinion; earlier?: boolean }>) {
  return () => {
    const { idPrefix, opinion, earlier } = handle.props
    return (
      <>
        <div>
          <p mix={css({ margin: '0 0 4px' })}>Rating</p>
          <StarRatingInput
            name="rating"
            idPrefix={`rating-${idPrefix}`}
            defaultValue={opinion.rating}
            disliked={opinion.disliked}
          />
        </div>
        <NotesField defaultValue={opinion.notes} earlier={earlier} />
      </>
    )
  }
}
