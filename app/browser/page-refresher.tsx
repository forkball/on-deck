import type { Handle } from 'remix/component'
import { clientEntry, ref } from 'remix/component'

// Reloads the page in place for as long as the server keeps rendering this: a
// page waiting on work renders it, and leaves it out once the work is done. A
// meta refresh can't do this alone, since a page reached by a link is patched
// in rather than loaded, and the browser never starts its timer.
export const PageRefresher = clientEntry(
  import.meta.url,
  function PageRefresher(handle: Handle<{ everyMs: number }>) {
    return () => (
      <span
        hidden
        mix={ref((_node, signal) => {
          const timer = setInterval(() => {
            // A failed reload is retried by the next one.
            void Promise.resolve(handle.frames.top.reload()).catch(() => {})
          }, handle.props.everyMs)
          signal.addEventListener('abort', () => clearInterval(timer), { once: true })
        })}
      />
    )
  },
)
