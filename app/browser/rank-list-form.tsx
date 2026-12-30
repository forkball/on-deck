import { clientEntry, css, on } from 'remix/component'

import { FriendPicker, membersInRun, type FriendOption, type FriendSelection } from './friend-picker.tsx'
import { SuggestInput } from './shared/suggest-input.tsx'
import { Button, Select } from '../ui/shared/form-controls.tsx'
import { card } from '../ui/shared/card.ts'
import { Field } from '../ui/shared/field.tsx'
import { joinWithAnd } from '../ui/shared/join-with-and.ts'
import { Poster } from '../ui/shared/poster.tsx'
import { stackList } from '../ui/shared/stack.ts'

export type ListedTitleOption = {
  mediaType: string
  // The catalog's id.
  key: string
  label: string
  sublabel?: string
  imageUrl?: string
}

export type RankListFormProps = {
  action: string
  // One per medium, in the member's order.
  mediaTypes: { value: string; label: string; suggestHref: string; placeholder: string }[]
  friends: FriendOption[]
  viewerLoggedTypes: string[]
  findPeopleHref: string
  minItems: number
  maxItems: number
  // What was sent, when the page is the answer to a list that was refused.
  initialItems: ListedTitleOption[]
  initialFriendIds: number[]
  runsLeftLabel: string
}

const quietLine = css({ margin: 0, fontSize: '13px', color: 'var(--muted)' })

const rowStyle = css({
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
  ...card({ padding: 'tight' }),
  boxShadow: 'none',
})

// The list someone is choosing between, built up a search at a time, and who
// it is for.
export const RankListForm = clientEntry<RankListFormProps>(import.meta.url, function RankListForm(handle) {
  let submitting = false
  let items = handle.props.initialItems
  let mediaType = handle.props.mediaTypes[0].value
  const { initialFriendIds } = handle.props
  const selection: FriendSelection = {
    mode: initialFriendIds.length > 0 ? 'group' : 'self',
    friendIds: new Set(initialFriendIds),
  }

  const isListed = (type: string, key: string) =>
    items.some((item) => item.mediaType === type && item.key === key)

  function setItems(next: ListedTitleOption[]) {
    items = next
    void handle.update()
  }

  return () => {
    const { action, mediaTypes, friends, viewerLoggedTypes, findPeopleHref, minItems, maxItems } =
      handle.props
    const searching = mediaTypes.find((type) => type.value === mediaType) ?? mediaTypes[0]
    const full = items.length >= maxItems

    const members = membersInRun(selection, friends, viewerLoggedTypes)
    const blockedBy = members.filter((member) => member.loggedTypes.length === 0).map(({ label }) => label)
    const noFriendsPicked = selection.mode === 'group' && members.length === 1
    const disabled = submitting || noFriendsPicked || blockedBy.length > 0 || items.length < minItems

    return (
      <form
        method="post"
        action={action}
        mix={[
          css({
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            marginTop: '20px',
            ...card({ padding: 'roomy' }),
          }),
          on('submit', () => {
            submitting = true
            void handle.update()
          }),
        ]}
      >
        <div mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}>
          {full ? (
            <p mix={quietLine}>That's {maxItems}, as many as one list holds.</p>
          ) : (
            <div mix={css({ display: 'flex', gap: '8px' })}>
              <Field label="What to search" labelHidden mix={css({ width: 'auto', flex: '0 0 auto' })}>
                <Select
                  mix={on('change', (event) => {
                    mediaType = (event.target as HTMLSelectElement).value
                    void handle.update()
                  })}
                >
                  {mediaTypes.map(({ value, label }) => (
                    <option key={value} value={value} selected={value === mediaType}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <SuggestInput
                key={searching.value}
                suggestHref={searching.suggestHref}
                label="Add a title"
                placeholder={searching.placeholder}
                collects
                onSelect={(suggestion) => {
                  if (isListed(searching.value, suggestion.key)) return
                  setItems([...items, { mediaType: searching.value, ...suggestion }])
                }}
              />
            </div>
          )}

          <ul hidden={items.length === 0} mix={css({ ...stackList(2), '&[hidden]': { display: 'none' } })}>
            {items.map((item) => (
              <li key={`${item.mediaType}:${item.key}`} mix={rowStyle}>
                <input type="hidden" name="item" value={`${item.mediaType}:${item.key}`} />
                <Poster src={item.imageUrl} size="tiny" />
                <span mix={css({ flex: '1 1 auto', minWidth: 0 })}>
                  {item.label}
                  <span mix={css({ display: 'block', fontSize: '12px', color: 'var(--muted)' })}>
                    {[mediaTypes.find((type) => type.value === item.mediaType)?.label, item.sublabel]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="bare"
                  aria-label={`Remove ${item.label}`}
                  mix={on('click', () => setItems(items.filter((other) => other !== item)))}
                >
                  ✕
                </Button>
              </li>
            ))}
          </ul>

          <p role="status" mix={quietLine}>
            {items.length === 0
              ? `Add between ${minItems} and ${maxItems} titles. You can mix movies, TV, books and games.`
              : `${items.length} of ${maxItems} added${items.length < minItems ? '. Add at least one more.' : ''}`}
          </p>
        </div>

        <FriendPicker
          friends={friends}
          selection={selection}
          onChange={() => void handle.update()}
          findPeopleHref={findPeopleHref}
        />

        {blockedBy.length > 0 && (
          <p mix={css({ margin: 0, fontSize: '13px', color: 'var(--danger)' })}>
            {joinWithAnd(blockedBy)} {blockedBy.length > 1 || blockedBy[0] === 'You' ? 'have' : 'has'} nothing
            logged to judge a list by.
          </p>
        )}

        <div>
          <Button type="submit" variant="primary" disabled={disabled} mix={css({ width: '100%' })}>
            {submitting ? 'Sending your list…' : 'Rank this list'}
          </Button>
          {handle.props.runsLeftLabel && (
            <p mix={css({ margin: '8px 0 0', fontSize: '13px', color: 'var(--muted)', textAlign: 'center' })}>
              {handle.props.runsLeftLabel}
            </p>
          )}
        </div>
      </form>
    )
  }
})
