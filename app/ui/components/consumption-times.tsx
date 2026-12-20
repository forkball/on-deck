import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { Consumption, TimeOpinion } from '../../data/consumptions.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { FrameForm } from '../../browser/frame-form.tsx'
import { Button } from '../shared/form-controls.tsx'
import { formatDay } from './dates.ts'
import { Modal } from './modal.tsx'
import { NotesField } from './notes-field.tsx'
import { Rated, StarRatingInput } from './star-rating.tsx'
import { PencilIcon } from './trigger-icons.tsx'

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

// Every time through a title on its detail page, each with its own rating and
// note, and the form that logs another. A time can be taken back while more
// than one is left: the last one goes by deleting the log, which says so.
//
// With a single time there is no list: the log above already shows its rating
// and note, which are that time's.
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
          <>
            <p mix={css({ margin: 0, color: 'var(--soft)' })}>{timesThrough(verbs.done, times.length)}</p>
            <ul
              mix={css({
                listStyle: 'none',
                margin: '8px 0',
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              })}
            >
              {times.map((time) => (
                <TimeRow
                  key={String(time.key)}
                  interactionId={id}
                  time={time}
                  title={title}
                  returnTo={returnTo}
                />
              ))}
            </ul>
          </>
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

interface TimeRowProps {
  interactionId: string
  time: Consumption
  title: string
  returnTo: string
}

function TimeRow(handle: Handle<TimeRowProps>) {
  return () => {
    const { interactionId, time, title, returnTo } = handle.props
    const day = formatDay(time.at)
    const timeId = String(time.key)
    const formId = `time-form-${interactionId}-${timeId}`
    const params = { interactionId, timeId }

    return (
      <li
        mix={css({ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' })}
      >
        <div>
          <p mix={css({ margin: 0, color: 'var(--muted)' })}>{day}</p>
          {(time.rating != null || time.disliked) && (
            <p mix={css({ margin: '2px 0 0' })}>
              <Rated values={time} />
            </p>
          )}
          {time.notes && <p mix={css({ margin: '2px 0 0', fontStyle: 'italic' })}>"{time.notes}"</p>}
        </div>
        <Modal
          id={`time-${interactionId}-${timeId}`}
          triggerLabel={`Edit ${day}`}
          triggerIcon={<PencilIcon />}
          title={`${title} · ${day}`}
        >
          <form
            id={formId}
            method="post"
            action={routes.interactions.updateTime.href(params)}
            mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
          >
            <input type="hidden" name="_method" value="PUT" />
            <input type="hidden" name="return_to" value={returnTo} />
            <OpinionFields
              idPrefix={`time-${interactionId}-${timeId}`}
              opinion={time}
              earlier={time.key !== 'latest'}
            />
            <FrameForm />
          </form>
          {/* Remove left, save right — see media-log-edit-modal.tsx. */}
          <div mix={css({ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' })}>
            <form method="post" action={routes.interactions.forgetTime.href(params)}>
              <input type="hidden" name="_method" value="DELETE" />
              <input type="hidden" name="return_to" value={returnTo} />
              <Button type="submit" variant="danger">
                Remove this time
              </Button>
              <FrameForm />
            </form>
            <Button type="submit" variant="primary" form={formId} mix={css({ marginLeft: 'auto' })}>
              Save
            </Button>
          </div>
        </Modal>
      </li>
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
