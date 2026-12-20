import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { Consumption } from '../../data/consumptions.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { FrameForm } from '../../browser/frame-form.tsx'
import { Button } from '../shared/form-controls.tsx'
import { formatDay } from './dates.ts'

// "Watched 3 times", for a log row with earlier times through behind it.
export function timesThrough(done: string, count: number): string {
  return `${done} ${count} times`
}

export interface ConsumptionTimesProps {
  interactionId: number
  // Newest first, as listConsumptions gives them.
  times: Consumption[]
  mediaType: ActiveMediaType
  returnTo: string
}

// Every time through a title on its detail page, and the button that logs
// another. Each time can be taken back while more than one is left: the last
// one goes by deleting the log, which says so.
export function ConsumptionTimes(handle: Handle<ConsumptionTimesProps>) {
  return () => {
    const { interactionId, times, mediaType, returnTo } = handle.props
    if (times.length === 0) return null
    const verbs = MEDIA_TYPE_UI[mediaType].statusVerbs
    const id = String(interactionId)

    return (
      <div mix={css({ marginTop: '8px', fontSize: '14px' })}>
        {times.length > 1 && (
          <>
            <p mix={css({ margin: 0, color: 'var(--soft)' })}>{timesThrough(verbs.done, times.length)}</p>
            <ul mix={css({ listStyle: 'none', margin: '4px 0 0', padding: 0 })}>
              {times.map((time) => {
                const day = formatDay(time.at)
                return (
                  <li
                    key={String(time.key)}
                    mix={css({ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--muted)' })}
                  >
                    {day}
                    <form
                      method="post"
                      action={routes.interactions.forgetTime.href({
                        interactionId: id,
                        timeId: String(time.key),
                      })}
                    >
                      <input type="hidden" name="_method" value="DELETE" />
                      <input type="hidden" name="return_to" value={returnTo} />
                      <Button type="submit" variant="bare" aria-label={`Remove ${day}`} title="Remove">
                        ×
                      </Button>
                      <FrameForm />
                    </form>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <form method="post" action={routes.interactions.again.href({ interactionId: id })}>
          <input type="hidden" name="return_to" value={returnTo} />
          <Button type="submit" variant="link">
            Log a {verbs.repeat}
          </Button>
          <FrameForm />
        </form>
      </div>
    )
  }
}
