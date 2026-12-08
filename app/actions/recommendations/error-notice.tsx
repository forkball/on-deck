import type { Handle } from 'remix/component'
import { css } from 'remix/component'
import { Link } from '../../ui/shared/form-controls.tsx'
import { card } from '../../ui/shared/card.ts'

// A link after the message, where there is somewhere to go about it — the run
// already in progress, when that is why this one was refused.
export interface ErrorLink {
  href: string
  label: string
}

// Why a request from the recommendations form or the lucky page was refused, at the
// top of the page it bounced back to. One box for both, so the two can't drift.
export function ErrorNotice(handle: Handle<{ error: string; link?: ErrorLink }>) {
  return () => {
    const { error, link } = handle.props
    return (
      <p mix={css({ ...card({ padding: 'row', tone: 'danger' }), margin: '0 0 16px' })}>
        {error}
        {link && (
          <>
            {' '}
            <Link href={link.href}>{link.label}</Link>
          </>
        )}
      </p>
    )
  }
}
