import { clientEntry, ref } from 'remix/component'

// Home and End for a CSS-only tab strip (ui/components/tabs.tsx): to the first
// and last tab, opening it. The one keyboard move it can't make on its own —
// the tabs are one radio group, which the browser already enters at the open
// tab and walks with the arrow keys, but a radio group has no Home or End.
// Without this the tabs work just the same, less those two keys.
//
// A leaf sentinel like StarRatingClearer: the strip is server-rendered, so this
// sits inside the group and reaches up to it rather than wrapping it.
export const TabGroupKeys = clientEntry(import.meta.url, function TabGroupKeys(handle) {
  return () => (
    <span
      hidden
      mix={ref((node, signal) => {
        const group = node.parentElement
        if (!group) return

        group.addEventListener(
          'keydown',
          (event) => {
            const { key, target } = event as KeyboardEvent
            if (key !== 'Home' && key !== 'End') return
            if (!(target instanceof HTMLInputElement) || target.parentElement !== group) return
            const radios = [...group.querySelectorAll<HTMLInputElement>(':scope > input[type="radio"]')]
            const next = key === 'Home' ? radios[0] : radios[radios.length - 1]
            if (!next) return
            event.preventDefault()
            next.focus()
            // click() checks it and fires `change`, as an arrow key would.
            if (!next.checked) next.click()
          },
          { signal },
        )
      })}
    />
  )
})
