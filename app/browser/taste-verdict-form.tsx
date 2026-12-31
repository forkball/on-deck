import { clientEntry, css, on } from 'remix/component'

import { Button, CheckboxOption, ChoiceGroup } from '../ui/shared/form-controls.tsx'
import { ProgressBar } from '../ui/shared/progress-bar.tsx'
import { Spinner } from '../ui/shared/spinner.tsx'
import { space } from '../ui/shared/spacing.ts'
import { clock, WaitingDetail } from '../ui/shared/waiting.tsx'
import { startClock } from './shared/start-clock.ts'

// The page isn't told how far an ask has got, so these are shown in turn as what
// it involves, and each has to be true of every ask.
const DETAILS = [
  'Going by your taste profile',
  'Looking for what you tend to enjoy',
  'Looking for what might put you off',
]

const waitingStyle = css({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  marginTop: space[3],
  color: 'var(--accent)',
  fontSize: '14px',
  fontWeight: 'bold',
  '& > :first-child': { flex: 'none' },
})

const clockStyle = css({
  marginLeft: 'auto',
  fontSize: '13px',
  fontWeight: 'normal',
  color: 'var(--muted)',
  fontVariantNumeric: 'tabular-nums',
})

export type TasteVerdictFormProps = {
  action: string
  returnTo: string
  sources: { value: string; label: string; checked: boolean }[]
  submitLabel: string
  primary: boolean
  // Why the last ask got no answer.
  error?: string
}

// The ask behind "Would you like it?". The answer is a model call that takes a
// few seconds, and the post waits for it, so the form shows itself working until
// the page with the answer is in place rather than look as if the tap didn't land.
// The page doesn't change until then, so a modal holding this stays open.
export const TasteVerdictForm = clientEntry<TasteVerdictFormProps>(
  import.meta.url,
  function TasteVerdictForm(handle) {
    let asking = false
    let elapsedMs = 0

    return () => {
      const { action, returnTo, sources, submitLabel, primary, error } = handle.props
      return (
        <form
          method="post"
          action={action}
          mix={on('rmx:navigation', async (event, signal) => {
            const form = event.currentTarget
            const settled = new AbortController()
            asking = true
            elapsedMs = 0
            void handle.update()
            startClock(0, AbortSignal.any([signal, settled.signal]), (ms) => {
              elapsedMs = ms
              void handle.update()
            })
            try {
              await event.finished
            } catch {
              // The runtime reports a failed navigation.
            }
            settled.abort()
            if (signal.aborted) return
            asking = false
            void handle.update()
            // A modal holding the form, kept open through the wait, follows
            // the page that came back: an ask renders it open, with the
            // answer or the reason there is none inside.
            const toggle = form
              .closest('[data-modal]')
              ?.querySelector<HTMLInputElement>('input[data-modal-toggle]')
            if (toggle) toggle.checked = toggle.defaultChecked
          })}
        >
          <input type="hidden" name="return_to" value={returnTo} />
          {/* Hidden rather than taken out, so an ask that fails comes back to
              the tastes that were ticked. */}
          <div hidden={asking}>
            <ChoiceGroup legend="Based on my taste in" legendSize="subsection" layout="row">
              {sources.map((source) => (
                <CheckboxOption name="source" value={source.value} checked={source.checked}>
                  {source.label}
                </CheckboxOption>
              ))}
            </ChoiceGroup>
            <Button
              type="submit"
              variant={primary ? 'primary' : 'default'}
              disabled={asking}
              mix={css({ marginTop: space[3] })}
            >
              {submitLabel}
            </Button>
            {error && <p mix={css({ color: 'var(--danger)', margin: `${space[2]} 0 0` })}>{error}</p>}
          </div>
          {/* Always here, since a screen reader only announces what changes
              inside a status it has already seen. */}
          <div role="status">
            {asking && (
              <>
                <ProgressBar />
                <div mix={waitingStyle}>
                  <Spinner />
                  <span>
                    Weighing it up…
                    <WaitingDetail lines={DETAILS} elapsedMs={elapsedMs} />
                  </span>
                  <span aria-hidden="true" mix={clockStyle}>
                    {clock(elapsedMs)}
                  </span>
                </div>
              </>
            )}
          </div>
        </form>
      )
    }
  },
)
