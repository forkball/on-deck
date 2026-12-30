import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { PHONE } from '../shared/breakpoints.ts'
import { ToggleLabel } from '../shared/form-controls.tsx'

// A page's primary actions floating above the phone's bottom navigation bar,
// where a thumb reaches them however far down the page is scrolled. Each item
// opens a Modal placed with `phone`. A wider screen has none of it: the page
// keeps those actions beside what they act on.
//
// Holds a small spacer in the flow so the end of the page scrolls clear of the
// floating controls.
export function FloatingActions(handle: Handle<{ children?: RemixNode }>) {
  return () => (
    <div mix={css({ display: 'none', [PHONE]: { display: 'block', height: '64px' } })}>
      <div
        mix={css({
          position: 'fixed',
          left: '16px',
          right: '16px',
          bottom: 'calc(72px + env(safe-area-inset-bottom))',
          zIndex: 910,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: '10px',
          pointerEvents: 'none',
        })}
      >
        {handle.props.children}
      </div>
    </div>
  )
}

export function FloatingAction(
  handle: Handle<{
    for: string
    icon: RemixNode
    label: string
    emphasis?: 'primary' | 'secondary'
  }>,
) {
  return () => {
    const { icon, label, emphasis = 'secondary' } = handle.props
    return (
      <ToggleLabel for={handle.props.for} variant={emphasis === 'primary' ? 'fab-primary' : 'fab'}>
        {icon}
        <span>{label}</span>
      </ToggleLabel>
    )
  }
}
