import { clientEntry, css, on, ref } from 'remix/component'

import { SuggestInput } from './shared/suggest-input.tsx'
import type { Suggestion } from './shared/suggestions.ts'
import { Spinner } from '../ui/shared/spinner.tsx'
import { Button } from '../ui/shared/form-controls.tsx'

export type SearchFormProps = {
  query: string
  searchHref: string
  suggestHref: string
  // Where picking a suggestion goes, with SUGGESTION_KEY_PLACEHOLDER standing
  // for the pick's key and, optionally, SEARCH_FROM_PLACEHOLDER for this
  // search's own url (what a page asks for to link back). The server resolves
  // the route: app/routes.ts can't be imported into the browser bundle (see
  // scripts/check-browser-bundle.ts), so the client only swaps the markers.
  pickHrefTemplate: string
  // Names the input for a screen reader.
  label: string
  placeholder: string
}

export const SUGGESTION_KEY_PLACEHOLDER = '__SUGGESTION_KEY__'
export const SEARCH_FROM_PLACEHOLDER = '__SEARCH_FROM__'

// Client-hydrated search box for the media searches and the people search.
// The <form> works as a plain GET without JS; this adds a submit spinner over
// it, since searching hits the catalog and imports results.
//
// Because the suggest endpoint already resolved a pick to an exact id,
// selecting one goes straight to pickHrefTemplate rather than resubmitting
// the search — which would cost two catalog calls and could resolve to a different
// item.
export const SearchForm = clientEntry<SearchFormProps>(import.meta.url, function SearchForm(handle) {
  let submitting = false

  function selectSuggestion(suggestion: Suggestion, query: string) {
    const { pickHrefTemplate, searchHref, query: initialQuery } = handle.props
    const from = `${searchHref}?q=${encodeURIComponent(query || initialQuery)}`
    window.location.href = pickHrefTemplate
      .replace(SUGGESTION_KEY_PLACEHOLDER, encodeURIComponent(suggestion.key))
      .replace(SEARCH_FROM_PLACEHOLDER, encodeURIComponent(from))
  }

  function setSubmitting(next: boolean) {
    submitting = next
    void handle.update()
  }

  return () => {
    const { searchHref, suggestHref, label, placeholder } = handle.props

    return (
      <form
        method="get"
        action={searchHref}
        mix={[
          css({ display: 'flex', alignItems: 'stretch', gap: '8px', marginBottom: '16px' }),
          on('submit', () => setSubmitting(true)),
          // The runtime swaps the results in around this form, which stays as it was:
          // still submitting, unless told the search is over.
          on('rmx:navigation', async (event, signal) => {
            try {
              await event.finished
            } catch {
              // The runtime reports a failed navigation.
            }
            if (!signal.aborted) setSubmitting(false)
          }),
          // Coming back from the back/forward cache restores the page mid-submit.
          ref((_, signal) => {
            window.addEventListener('pageshow', () => setSubmitting(false), { signal })
          }),
        ]}
      >
        <SuggestInput
          suggestHref={suggestHref}
          label={label}
          placeholder={placeholder}
          name="q"
          initialQuery={handle.props.query}
          // Only on a fresh search: with results below, focus would pull a
          // keyboard or screen reader back above them.
          autofocus={!handle.props.query}
          onSelect={selectSuggestion}
        />

        <Button
          type="submit"
          variant="primary"
          disabled={submitting}
          mix={css({
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            flexShrink: 0,
          })}
        >
          {submitting && <Spinner />}
          {submitting ? 'Searching…' : 'Search'}
        </Button>
      </form>
    )
  }
})
