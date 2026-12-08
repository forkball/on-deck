import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

// The ring shown beside "Searching…"/"Importing…" while a request is in
// flight. Decorative: the text next to it says what is happening.
const spinnerStyle = css({
  '@keyframes spinner-spin': {
    from: { transform: 'rotate(0deg)' },
    to: { transform: 'rotate(360deg)' },
  },
  display: 'inline-block',
  width: '13px',
  height: '13px',
  borderRadius: '50%',
  border: '2px solid currentColor',
  borderTopColor: 'transparent',
  animation: 'spinner-spin 0.6s linear infinite',
  // Slowed rather than stopped: a still ring with a gap in it doesn't read
  // as "working".
  '@media (prefers-reduced-motion: reduce)': { animationDuration: '2s' },
})

// Where a list goes while it loads: the ring at list size, centred in a band
// about as tall as the first rows. A style object rather than only the
// component below, for SubmitOnChange, which puts its own behaviour on the slot.
export const LIST_SPINNER_SLOT = {
  display: 'flex',
  justifyContent: 'center',
  padding: '48px 0',
  color: 'var(--muted)',
} satisfies Parameters<typeof css>[0]

// `size` for a ring standing in for a whole list rather than beside a word.
export function Spinner(handle: Handle<{ size?: number }>) {
  return () => {
    const { size } = handle.props
    return (
      <span
        aria-hidden="true"
        mix={[
          spinnerStyle,
          size ? css({ width: `${size}px`, height: `${size}px`, borderWidth: '3px' }) : undefined,
        ]}
      />
    )
  }
}

// A list's place held while it loads, server-rendered: the profile's tabs,
// streamed in behind it. Says so for a screen reader, since the ring doesn't.
//
// A streamed list only arrives with JavaScript, so without it the ring would
// turn forever. `noScript` is what shows in its place then: a way to the list
// that doesn't need it.
export function ListSpinner(handle: Handle<{ noScript?: RemixNode }>) {
  return () => (
    <div role="status" aria-label="Loading" mix={css(LIST_SPINNER_SLOT)}>
      <span mix={css({ display: 'contents', '@media (scripting: none)': { display: 'none' } })}>
        <Spinner size={28} />
      </span>
      {handle.props.noScript && <noscript>{handle.props.noScript}</noscript>}
    </div>
  )
}
