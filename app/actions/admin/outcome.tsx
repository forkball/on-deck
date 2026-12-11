import type { Handle } from 'remix/component'
import { redirect } from 'remix/response/redirect'

import { Toast } from '../../ui/components/toast.tsx'

// What an admin form post came to, carried back to the page it was sent from
// on the redirect's query string and shown there as a toast. Every admin form
// redirects rather than rendering, so a reload never posts it again.

export type AdminOutcome = { notice: string } | { error: string }

// `href` is a page's own path, with no query of its own to keep.
export function redirectWithOutcome(href: string, outcome: AdminOutcome): Response {
  return redirect(`${href}?${new URLSearchParams(outcome)}`, 303)
}

export interface OutcomeMessages {
  notice: string | null
  error: string | null
}

export function outcomeFrom(url: URL): OutcomeMessages {
  return { notice: url.searchParams.get('notice'), error: url.searchParams.get('error') }
}

export function OutcomeToast(handle: Handle<{ outcome: OutcomeMessages }>) {
  return () => {
    const { notice, error } = handle.props.outcome
    return (
      <>
        {notice && <Toast message={notice} />}
        {error && <Toast message={error} variant="error" />}
      </>
    )
  }
}
