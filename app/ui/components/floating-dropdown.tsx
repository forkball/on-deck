import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { FloatingDropdownCloser } from '../../browser/floating-dropdown-closer.tsx'
import { buttonFrameClass } from '../shared/form-controls.tsx'

// Native <details>/<summary>, so many can exist independently on one page —
// one per search result row.
export function FloatingDropdown(
  handle: Handle<{
    triggerLabel: string
    children?: RemixNode
    // A trigger at the right edge of its container needs 'right', or the
    // 240px panel opens off the side of the page.
    align?: 'left' | 'right'
    // A trigger that sits beside a heading rather than in a row of buttons:
    // a smaller button.
    compact?: boolean
    // Drawn in place of the label, which becomes the trigger's accessible name
    // and tooltip — for a row too narrow to spare the words.
    icon?: RemixNode
    // An `icon` trigger with no frame until it is pointed at or open, for a menu
    // that repeats down a list.
    quiet?: boolean
  }>,
) {
  return () => {
    const { triggerLabel, children, align = 'left', compact, icon, quiet } = handle.props

    return (
      // data-close-on-submit: a form inside posted in place folds the dropdown
      // once it has saved (browser/shared/submit-in-place.ts).
      <details mix={css({ position: 'relative', display: 'inline-block' })} data-close-on-submit>
        <summary
          // `icon`, `quiet` and `compact` are sized in app.css, beside the button look.
          class={buttonFrameClass(
            'default',
            icon ? (quiet ? 'icon quiet' : 'icon') : compact ? 'compact' : undefined,
          )}
          aria-label={icon ? triggerLabel : undefined}
          title={icon ? triggerLabel : undefined}
          mix={css({
            cursor: 'pointer',
            listStyle: 'none',
            display: 'inline-block',
            '&::-webkit-details-marker': { display: 'none' },
          })}
        >
          {icon ?? triggerLabel}
        </summary>
        <div
          mix={css({
            position: 'absolute',
            top: 'calc(100% + 4px)',
            ...(align === 'right' ? { right: 0 } : { left: 0 }),
            zIndex: 10,
            backgroundColor: 'var(--paper)',
            border: '1px solid var(--text)',
            borderRadius: '8px',
            padding: '12px',
            minWidth: '240px',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
          })}
        >
          {children}
        </div>
        <FloatingDropdownCloser />
      </details>
    )
  }
}
