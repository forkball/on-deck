import type { Handle } from 'remix/component'
import { css } from 'remix/component'

// The count beside a heading, muted and in brackets: "Results (12)". `small`
// for an <h3> under a section's <h2>, where the heading is smaller too.
export function HeadingCount(handle: Handle<{ count: number; small?: boolean }>) {
  return () => {
    const { count, small } = handle.props
    return (
      <span mix={css({ color: 'var(--muted)', fontSize: small ? '13px' : '14px', fontWeight: 400 })}>
        ({count})
      </span>
    )
  }
}
