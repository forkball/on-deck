import { clientEntry, css, on, ref } from 'remix/component'

import { SuggestionDropdown } from './shared/suggestion-dropdown.tsx'
import { Spinner } from '../ui/shared/spinner.tsx'
import {
  createSuggestionFetcher,
  EMPTY_SUGGEST_STATE,
  type SuggestState,
  type Suggestion,
} from './shared/suggestions.ts'
import { Button, TextInput } from '../ui/shared/form-controls.tsx'
import { Field } from '../ui/shared/field.tsx'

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
// Also drives the autosuggest dropdown (debounced request to suggestHref).
// Because the suggest endpoint already resolved a pick to an exact id,
// selecting one goes straight to pickHrefTemplate rather than resubmitting
// the search — which would cost two catalog calls and could resolve to a different
// item.
export const SearchForm = clientEntry<SearchFormProps>(import.meta.url, function SearchForm(handle) {
  let submitting = false
  let query = handle.props.query
  let suggestState: SuggestState = EMPTY_SUGGEST_STATE

  const fetcher = createSuggestionFetcher({
    suggestHref: handle.props.suggestHref,
    signal: handle.signal,
    onChange: (state) => {
      suggestState = state
      void handle.update()
    },
  })

  function selectSuggestion(suggestion: Suggestion) {
    const { pickHrefTemplate, searchHref, query: initialQuery } = handle.props
    const from = `${searchHref}?q=${encodeURIComponent(query || initialQuery)}`
    window.location.href = pickHrefTemplate
      .replace(SUGGESTION_KEY_PLACEHOLDER, encodeURIComponent(suggestion.key))
      .replace(SEARCH_FROM_PLACEHOLDER, encodeURIComponent(from))
  }

  return () => {
    const { searchHref, label, placeholder } = handle.props

    return (
      <form
        method="get"
        action={searchHref}
        mix={[
          css({ display: 'flex', alignItems: 'stretch', gap: '8px', marginBottom: '16px' }),
          on('submit', () => {
            submitting = true
            void handle.update()
          }),
        ]}
      >
        <div
          mix={[
            css({ position: 'relative', flex: 1, minWidth: 0 }),
            ref((node, signal) => {
              document.addEventListener(
                'click',
                (event) => {
                  if (!(event.target instanceof Node) || node.contains(event.target)) return
                  suggestState = EMPTY_SUGGEST_STATE
                  void handle.update()
                },
                { signal },
              )
            }),
          ]}
        >
          <Field label={label} labelHidden>
            <TextInput
              name="q"
              value={query}
              autocomplete="off"
              // Only on a fresh search: with results below, focus would pull a
              // keyboard or screen reader back above them.
              autofocus={!handle.props.query}
              placeholder={placeholder}
              mix={[
                on('input', (event) => {
                  query = (event.target as HTMLInputElement).value
                  fetcher.query(query)
                  void handle.update()
                }),
                on('keydown', (event) => {
                  if (event.key !== 'Escape') return
                  suggestState = EMPTY_SUGGEST_STATE
                  void handle.update()
                }),
              ]}
            />
          </Field>
          {suggestState.open && <SuggestionDropdown state={suggestState} onSelect={selectSuggestion} />}
        </div>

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
