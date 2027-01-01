import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { Consumption, ConsumptionKey, TimeOpinion } from '../../data/consumptions.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { FrameForm } from '../../browser/frame-form.tsx'
import { Button, Link } from '../shared/form-controls.tsx'
import { DateField } from './date-field.tsx'
import { formatDay } from './dates.ts'
import { FloatingDropdown } from './floating-dropdown.tsx'
import { Modal } from './modal.tsx'
import { NotesField } from './notes-field.tsx'
import { StarRatingInput } from './star-rating.tsx'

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
// logs another. Each time's own rating, note and date are in the log's edit
// modal, one at a time (TimePanel), so the page shows only the latest's.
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
            <DateField label={`${verbs.done} on`} defaultValue={Date.now()} />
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

// The frame in the log's edit modal that holds one time through. The picker's
// entries load into it, so the page carries one time's form however many
// there are.
export const LOG_TIME_FRAME = 'log-time'

export interface TimePanelProps {
  interactionId: number
  times: Consumption[]
  // Which time to show; the latest when it names none of them.
  selected: ConsumptionKey | null
  returnTo: string
  // The title's page with `?time=` set to a time: where a picked entry goes
  // without the client runtime, and what the frame loads with it.
  timeHref: (key: ConsumptionKey) => string
  // The latest time's form: the log's own, which also edits the status.
  latestForm: (removeLatest: RemixNode) => RemixNode
}

// One time through in the log's edit modal, under a "Which time?" dropdown of
// every time, newest first.
export function TimePanel(handle: Handle<TimePanelProps>) {
  return () => {
    const { interactionId, times, selected, returnTo, timeHref, latestForm } = handle.props
    const time = times.find(({ key }) => key === selected) ?? times[0]
    if (!time) return null
    const id = String(interactionId)

    return (
      <div>
        <div mix={css({ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' })}>
          <span mix={css({ fontSize: '13px', color: 'var(--soft)' })}>Which time?</span>
          <FloatingDropdown triggerLabel={timeLabel(time)} compact>
            <ul
              mix={css({
                listStyle: 'none',
                margin: 0,
                padding: 0,
                maxHeight: '320px',
                overflowY: 'auto',
                whiteSpace: 'nowrap',
              })}
            >
              {times.map((entry) => (
                <li key={String(entry.key)}>
                  <Link
                    href={timeHref(entry.key)}
                    variant="menu"
                    aria-current={entry.key === time.key ? 'true' : undefined}
                    data-rmx-target={LOG_TIME_FRAME}
                    data-rmx-history="replace"
                    data-rmx-reset-scroll="manual"
                  >
                    {timeLabel(entry)}
                    {ratingNote(entry)}
                  </Link>
                </li>
              ))}
            </ul>
          </FloatingDropdown>
        </div>
        {time.key === 'latest' ? (
          latestForm(<RemoveTimeForm interactionId={id} timeId="latest" returnTo={returnTo} variant="link" />)
        ) : (
          <EarlierTimeForm interactionId={id} time={time} returnTo={returnTo} />
        )}
      </div>
    )
  }
}

function timeLabel(time: Consumption): string {
  return time.key === 'latest' ? `${formatDay(time.at)} (latest)` : formatDay(time.at)
}

// What was thought of it, short enough for a menu row: " · 3.5★".
function ratingNote(time: Consumption): string {
  if (time.disliked) return ' · not for me'
  return time.rating == null ? '' : ` · ${time.rating}★`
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
          <DateField label="Date" defaultValue={time.at} />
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
