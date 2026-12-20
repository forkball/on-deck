import { clientEntry, css, on } from 'remix/component'

import { Button, CheckboxOption, ChoiceGroup } from '../ui/shared/form-controls.tsx'
import { Spinner } from '../ui/shared/spinner.tsx'
import { space } from '../ui/shared/spacing.ts'

export type TasteVerdictFormProps = {
  action: string
  returnTo: string
  sources: { value: string; label: string; checked: boolean }[]
  submitLabel: string
  primary: boolean
}

// The ask behind "Would you like it?". The answer is a model call that takes a
// few seconds, and the post waits for it, so the button stays busy until the
// page with the answer is in place rather than look as if the tap didn't land.
// The page doesn't change until then, so a modal holding this stays open.
export const TasteVerdictForm = clientEntry<TasteVerdictFormProps>(
  import.meta.url,
  function TasteVerdictForm(handle) {
    let asking = false

    return () => {
      const { action, returnTo, sources, submitLabel, primary } = handle.props
      return (
        <form
          method="post"
          action={action}
          mix={on('rmx:navigation', async (event, signal) => {
            const form = event.currentTarget
            asking = true
            void handle.update()
            try {
              await event.finished
            } catch {
              // The runtime reports a failed navigation.
            }
            if (signal.aborted) return
            asking = false
            void handle.update()
            // A modal holding the form, kept open through the wait, closes
            // onto the answer unless the page came back wanting it open: a
            // refused ask renders it open, with the reason inside.
            const toggle = form
              .closest('[data-modal]')
              ?.querySelector<HTMLInputElement>('input[data-modal-toggle]')
            if (toggle) toggle.checked = toggle.defaultChecked
          })}
        >
          <input type="hidden" name="return_to" value={returnTo} />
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
            mix={css({ marginTop: space[3], display: 'inline-flex', alignItems: 'center', gap: space[2] })}
          >
            {asking ? (
              <>
                <Spinner /> Weighing it up…
              </>
            ) : (
              submitLabel
            )}
          </Button>
        </form>
      )
    }
  },
)
