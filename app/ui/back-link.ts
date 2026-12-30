export interface BackLink {
  href: string
  label: string
}

// The query parameter a detail page is told where it was opened from by.
//
// Spelled once, and next to the function that reads it back: a list writes it
// and this module reads it, so the two ends agreeing is the whole of the
// contract.
export const RETURN_TO_PARAM = 'from'

// A link to `href` that carries the list it was opened from, so the page it
// lands on can offer a way back to exactly that list — the page it was on, the
// filter it had, and so on.
export function withReturnTo(href: string, returnTo: string): string {
  return `${href}?${RETURN_TO_PARAM}=${encodeURIComponent(returnTo)}`
}

// A return-to value is untrusted — a query param or a form field — so only a
// same-origin relative path is let through. Otherwise every "back" link and
// every redirect after a form post is an open redirect. The one copy of this
// rule: the login form and the where-to-watch picker redirect with it too.
//
// Resolved rather than pattern-matched, because the browser resolves it too:
// it reads `\` as `/` and drops tabs and newlines, so a path that doesn't start
// with `//` as written can still start with `//` once parsed. Resolving against
// a placeholder origin and checking we are still on it catches every such
// spelling at once. The value itself is returned unchanged — it is the same
// URL either way, and re-serialising would re-encode what the caller wrote.
const RESOLVE_BASE = 'http://return-path.invalid'

export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/')) return null
  try {
    if (new URL(value, RESOLVE_BASE).origin !== RESOLVE_BASE) return null
  } catch {
    return null
  }
  return value
}

// The return path a posted form carries in its hidden `return_to` field, under
// the same rule. A file posted under that name is no path at all.
export function formReturnPath(formData: FormData): string | null {
  const value = formData.get('return_to')
  return typeof value === 'string' ? safeReturnPath(value) : null
}

// `path` with `params` set on its query, for a return path that may or may not
// already carry one. Expects a path safeReturnPath has let through; resolved
// against the same placeholder origin, which is then dropped again.
export function withSearchParams(path: string, params: Record<string, string>): string {
  const url = new URL(path, RESOLVE_BASE)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  return `${url.pathname}${url.search}${url.hash}`
}

// Ordered most-specific first: /profile/watched has to beat /profile.
const DESTINATIONS: [test: RegExp, label: string][] = [
  [/^\/profile\/watched/, 'your log'],
  [/^\/profile\/following/, 'following'],
  [/^\/profile\/followers/, 'followers'],
  [/^\/profile/, 'your profile'],
  [/^\/(movies|tv|books)\/search/, 'search'],
  [/^\/recommendations\/rankings\/\d+/, 'this ranking'],
  [/^\/recommendations\/rankings/, 'your lists'],
  [/^\/recommendations\/shortlist/, 'your shortlists'],
  [/^\/recommendations\/lucky/, 'your lucky picks'],
  [/^\/recommendations\/\d+/, 'these recommendations'],
  [/^\/recommendations/, 'recommendations'],
  [/^\/users\/\d+\/watched/, 'their log'],
  [/^\/users\/\d+/, 'their profile'],
  [/^\/users\/search/, 'people'],
  [/^\/notifications/, 'notifications'],
  // Exact, so it can't swallow every other path. The landing page's feed links
  // into runs, and without this those come back as a bare "Back".
  [/^\/$/, 'home'],
]

// Only when there's somewhere meaningful to go back to. A fixed parent link
// would duplicate the nav; this appears only when the page was actually reached
// from somewhere, and names that place.
export function backLinkFrom(from: string | null | undefined): BackLink | null {
  const href = safeReturnPath(from)
  if (!href) return null

  const path = href.split('?')[0]
  const match = DESTINATIONS.find(([test]) => test.test(path))
  return { href, label: match ? `← Back to ${match[1]}` : '← Back' }
}
