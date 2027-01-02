import type { Handle } from 'remix/component'
import { css, on, ref } from 'remix/component'

import { TextInput } from '../../ui/shared/form-controls.tsx'
import { Field } from '../../ui/shared/field.tsx'
import { SuggestionDropdown } from './suggestion-dropdown.tsx'
import {
  createSuggestionFetcher,
  EMPTY_SUGGEST_STATE,
  type SuggestState,
  type Suggestion,
} from './suggestions.ts'

export interface SuggestInputProps {
  // Read once: give the input a `key` that changes with it.
  suggestHref: string
  label: string
  placeholder: string
  name?: string
  initialQuery?: string
  autofocus?: boolean
  // Picking empties the box for the next one, and Enter picks the first
  // suggestion rather than submitting the form around it.
  collects?: boolean
  // With what was typed to find it.
  onSelect: (suggestion: Suggestion, query: string) => void
}

// A text box that suggests catalog entries or people as you type, with the
// dropdown under it.
export function SuggestInput(handle: Handle<SuggestInputProps>) {
  let query = handle.props.initialQuery ?? ''
  let suggestState: SuggestState = EMPTY_SUGGEST_STATE
  let input: HTMLInputElement | undefined

  const fetcher = createSuggestionFetcher({
    suggestHref: handle.props.suggestHref,
    signal: handle.signal,
    onChange: (state) => {
      suggestState = state
      void handle.update()
    },
  })

  function close() {
    suggestState = EMPTY_SUGGEST_STATE
    void handle.update()
  }

  function select(suggestion: Suggestion) {
    const typed = query
    if (handle.props.collects) {
      query = ''
      fetcher.query('')
      input?.focus()
    }
    handle.props.onSelect(suggestion, typed)
  }

  return () => {
    const { label, placeholder, name, autofocus, collects } = handle.props

    return (
      <div
        mix={[
          css({ position: 'relative', flex: 1, minWidth: 0 }),
          ref((node, signal) => {
            document.addEventListener(
              'click',
              (event) => {
                if (!(event.target instanceof Node) || node.contains(event.target)) return
                close()
              },
              { signal },
            )
            // A search replaces the suggestions, including any still on their way,
            // which would open over its results.
            node.closest('form')?.addEventListener('submit', () => fetcher.query(''), { signal })
          }),
        ]}
      >
        <Field label={label} labelHidden>
          <TextInput
            name={name}
            value={query}
            autocomplete="off"
            autofocus={autofocus}
            placeholder={placeholder}
            mix={[
              ref((node) => {
                input = node
              }),
              on('input', (event) => {
                query = (event.target as HTMLInputElement).value
                fetcher.query(query)
                void handle.update()
              }),
              on('keydown', (event) => {
                if (event.key === 'Escape') close()
                if (event.key !== 'Enter' || !collects) return
                event.preventDefault()
                const [first] = suggestState.suggestions
                if (first) select(first)
              }),
            ]}
          />
        </Field>
        {suggestState.open && <SuggestionDropdown state={suggestState} onSelect={select} />}
      </div>
    )
  }
}
