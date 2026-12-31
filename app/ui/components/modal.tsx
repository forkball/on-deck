import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'
import { ToggleLabel } from '../shared/form-controls.tsx'

type CSSStyle = Parameters<typeof css>[0]

// Computed selector keys need the cast — same as tabsStyle in media-tabs.tsx.
function modalStyle(id: string): CSSStyle {
  const style: Record<string, unknown> = {
    '& .modal-toggle': {
      position: 'absolute',
      width: 0,
      height: 0,
      opacity: 0,
      pointerEvents: 'none',
    },
    '& .modal-overlay': {
      display: 'none',
      position: 'fixed',
      inset: 0,
      backgroundColor: 'var(--scrim)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '16px',
      zIndex: 1000,
    },
  }
  style[`&:has(#${id}:checked) .modal-overlay`] = { display: 'flex' }
  return style as CSSStyle
}

// CSS-only, driven by a visually-hidden checkbox. Deliberately not `:target`,
// which put modal state in the URL — after submitting and being redirected
// away, Back returned to the fragment and silently reopened the modal.
//
// The trigger is a ToggleLabel drawn as a button. On a phone a page can open
// it from its FloatingActions instead; `phone` says how the modal sits then,
// with the rules in app.css under `[data-modal].phone-bar`.
export function Modal(
  handle: Handle<{
    id: string
    // Omitted when nothing opens this by hand — see PasswordConfirmModal,
    // which is opened by a form submit or by the server rendering it open.
    triggerLabel?: string
    // Drawn in place of the label, which becomes the trigger's accessible name
    // and tooltip — as FloatingDropdown's `icon`.
    triggerIcon?: RemixNode
    title?: string
    // `bar`: on a phone the page's FloatingActions opens this, so the trigger
    // here is hidden there. `barOnly`: that is the only way in, and a wider
    // screen, which shows the content inline, has none of it.
    phone?: 'bar' | 'barOnly'
    // Renders already open. The server needs this to put a rejected modal
    // form back in front of someone — without it a 400 comes back as a page
    // with the error hidden behind a trigger they'd have to find again.
    defaultOpen?: boolean
    // False when the content has its own way out.
    closeButton?: boolean
    // A narrower box, for a line or two of explanation rather than a form.
    small?: boolean
    // A tap on the dimmed page around the box closes it. Opt-in: a modal
    // holding a half-written form shouldn't lose it to a stray tap.
    closeOnOutsideTap?: boolean
    children?: RemixNode
  }>,
) {
  return () => {
    const {
      id,
      triggerLabel,
      triggerIcon,
      title,
      phone,
      defaultOpen,
      closeButton = true,
      small,
      closeOnOutsideTap,
      children,
    } = handle.props

    return (
      // data-modal and data-modal-toggle are how a form posted in place finds
      // the modal to close (browser/shared/submit-in-place.ts); the classes
      // are only for the styles above.
      <div
        mix={css(modalStyle(id))}
        data-modal
        class={phone && ['phone-bar', phone === 'barOnly' && 'wide-hidden'].filter(Boolean).join(' ')}
      >
        <input type="checkbox" id={id} class="modal-toggle" checked={defaultOpen} data-modal-toggle />

        {triggerLabel && (
          <ToggleLabel
            for={id}
            variant="button"
            icon={!!triggerIcon}
            aria-label={triggerIcon ? triggerLabel : undefined}
            title={triggerIcon ? triggerLabel : undefined}
          >
            {triggerIcon ?? triggerLabel}
          </ToggleLabel>
        )}

        <div class="modal-overlay">
          {/* Behind the box and filling the overlay, so only a tap that
              misses the box lands on it. Hidden from screen readers, which
              have the ✕. */}
          {closeOnOutsideTap && (
            <ToggleLabel
              for={id}
              class="modal-backdrop"
              aria-hidden="true"
              mix={css({ position: 'absolute', inset: 0, cursor: 'default' })}
            />
          )}
          <div
            mix={css({
              position: 'relative',
              backgroundColor: 'var(--paper)',
              borderRadius: '8px',
              padding: small ? '20px' : '24px',
              maxWidth: small ? '320px' : '480px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
            })}
          >
            <div
              mix={css({
                display: 'flex',
                justifyContent: title ? 'space-between' : 'flex-end',
                alignItems: 'center',
                gap: '12px',
                marginBottom: title ? '16px' : '8px',
              })}
            >
              {title && <h3 mix={css({ margin: 0 })}>{title}</h3>}
              {closeButton && (
                <ToggleLabel for={id} tapArea>
                  <span mix={css({ fontSize: '20px' })}>✕</span>
                </ToggleLabel>
              )}
            </div>
            {children}
          </div>
        </div>
      </div>
    )
  }
}
