import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { PHONE } from '../shared/breakpoints.ts'
import { ToggleLabel } from '../shared/form-controls.tsx'

// A page's actions along the bottom of a phone screen, where a thumb reaches
// them however far down the page is scrolled. Each item opens a Modal placed
// with `phone`. A wider screen has none of it: the page keeps those actions
// beside what they act on.
//
// It holds its own height in the flow, so the end of the page can scroll out
// from under it.
export function BottomBar(handle: Handle<{ children?: RemixNode }>) {
  return () => (
    <div
      mix={css({
        display: 'none',
        [PHONE]: { display: 'block', height: 'calc(72px + env(safe-area-inset-bottom))' },
      })}
    >
      <div
        mix={css({
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 900,
          display: 'flex',
          backgroundColor: 'var(--paper)',
          borderTop: '1px solid var(--rule)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        })}
      >
        {handle.props.children}
      </div>
    </div>
  )
}

export function BottomBarItem(handle: Handle<{ for: string; icon: RemixNode; label: string }>) {
  return () => {
    const { icon, label } = handle.props
    return (
      <ToggleLabel for={handle.props.for} variant="bar">
        {icon}
        <span>{label}</span>
      </ToggleLabel>
    )
  }
}
