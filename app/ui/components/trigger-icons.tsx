import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

// Icons for icon-only triggers, drawn at the notification bell's weight. The
// log control's two states are a plus for a work not yet logged and a pencil
// for one that is, on every page that offers one. Decorative: the trigger they
// sit in carries the words as its name.
function TriggerIcon(handle: Handle<{ children?: RemixNode }>) {
  return () => (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      mix={css({ display: 'block' })}
    >
      {handle.props.children}
    </svg>
  )
}

export function PlusIcon() {
  return () => (
    <TriggerIcon>
      <path d="M12 5v14M5 12h14" />
    </TriggerIcon>
  )
}

export function PencilIcon() {
  return () => (
    <TriggerIcon>
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </TriggerIcon>
  )
}

// A menu of what else can be done with a row.
export function MoreIcon() {
  return () => (
    <TriggerIcon>
      <path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3" />
    </TriggerIcon>
  )
}

// "Would I like this?", which asks a model.
export function SparkleIcon() {
  return () => (
    <TriggerIcon>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" />
    </TriggerIcon>
  )
}
