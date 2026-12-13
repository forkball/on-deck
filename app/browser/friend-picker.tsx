import type { Handle } from 'remix/component'
import { css, on } from 'remix/component'
import {
  Button,
  CheckboxOption,
  ChoiceGroup,
  Link,
  RadioOption,
  TextInput,
} from '../ui/shared/form-controls.tsx'
import { Field } from '../ui/shared/field.tsx'
import { joinWithAnd } from '../ui/shared/join-with-and.ts'

export type FriendOption = {
  id: number
  label: string
  loggedTypes: string[]
}

const FRIENDS_PAGE_SIZE = 8

// Who has been picked. The picker writes it and the form around it reads it,
// to work out who a run is for; search and paging are the picker's own state,
// since nothing outside it reads them.
export interface FriendSelection {
  mode: 'self' | 'group'
  friendIds: Set<number>
}

export function newFriendSelection(): FriendSelection {
  return { mode: 'self', friendIds: new Set() }
}

// Everyone a run would be made for: the viewer, then the friends ticked while
// "With friends" is chosen. A friend ticked and then left behind by switching
// back to "Just me" isn't in it.
export function membersInRun(
  selection: FriendSelection,
  friends: FriendOption[],
  viewerLoggedTypes: string[],
): { label: string; loggedTypes: string[] }[] {
  return [
    { label: 'You', loggedTypes: viewerLoggedTypes },
    ...(selection.mode === 'group' ? friends.filter((friend) => selection.friendIds.has(friend.id)) : []),
  ]
}

// Why a lucky draw can't run: "Ivan has no movies logged to draw from",
// "You and Ivan have no movies logged to draw from".
export function nothingToDrawFrom(blockedBy: { label: string }[], pluralNoun: string): string {
  const have = blockedBy.length > 1 || blockedBy[0]?.label === 'You'
  return `${joinWithAnd(blockedBy.map((member) => member.label))} ${have ? 'have' : 'has'} no ${pluralNoun} logged to draw from.`
}

export interface FriendPickerProps {
  friends: FriendOption[]
  selection: FriendSelection
  // Called after `selection` changes, for the form to render again.
  onChange: () => void
  findPeopleHref: string
}

// "Who's this for" — self, or a searchable, paged group of friends. Shared by
// the shortlist and lucky-draw forms, the only two levers a lucky draw reads.
//
// Filters and pages client-side, but every checkbox stays mounted and only
// its visibility toggles, so a selection made before paging away isn't lost.
export function FriendPicker(handle: Handle<FriendPickerProps>) {
  let search = ''
  let page = 1

  const setMode = (mode: 'self' | 'group') => {
    handle.props.selection.mode = mode
    handle.props.onChange()
  }
  const toggleFriend = (id: number, checked: boolean) => {
    const { friendIds } = handle.props.selection
    if (checked) friendIds.add(id)
    else friendIds.delete(id)
    handle.props.onChange()
  }
  const setPage = (next: number) => {
    page = next
    void handle.update()
  }

  return () => {
    const { friends, selection, findPeopleHref } = handle.props
    const { mode, friendIds: selectedFriendIds } = selection

    const query = search.trim().toLowerCase()
    const filtered = query ? friends.filter((friend) => friend.label.toLowerCase().includes(query)) : friends
    const totalPages = Math.max(1, Math.ceil(filtered.length / FRIENDS_PAGE_SIZE))
    const clampedPage = Math.min(page, totalPages)
    const start = (clampedPage - 1) * FRIENDS_PAGE_SIZE
    const visibleIds = new Set(filtered.slice(start, start + FRIENDS_PAGE_SIZE).map((friend) => friend.id))

    return (
      <div>
        <ChoiceGroup
          legend="Who's this for?"
          layout="row"
          hint={
            friends.length === 0 && (
              <>
                <Link href={findPeopleHref}>Find and follow people</Link> to build a group.
              </>
            )
          }
        >
          <RadioOption
            name="mode"
            value="self"
            defaultChecked={mode === 'self'}
            mix={on('change', () => setMode('self'))}
          >
            Just me
          </RadioOption>
          <RadioOption
            name="mode"
            value="group"
            defaultChecked={mode === 'group'}
            disabled={friends.length === 0}
            mix={on('change', () => setMode('group'))}
          >
            With friends
          </RadioOption>
        </ChoiceGroup>

        {friends.length === 0 ? null : (
          <div
            mix={css({
              display: mode === 'group' ? 'flex' : 'none',
              flexDirection: 'column',
              gap: '8px',
              marginTop: '12px',
            })}
          >
            <Field label="Search friends" labelHidden>
              <TextInput
                placeholder="Search friends…"
                value={search}
                mix={on('input', (event) => {
                  search = (event.target as HTMLInputElement).value
                  page = 1
                  void handle.update()
                })}
              />
            </Field>

            {filtered.length === 0 && (
              <p mix={css({ margin: 0, fontSize: '13px', color: 'var(--muted)' })}>
                No friends match "{search}".
              </p>
            )}

            <div mix={css({ display: 'flex', flexDirection: 'column', gap: '4px' })}>
              {friends.map((friend) => (
                <CheckboxOption
                  key={friend.id}
                  hidden={!visibleIds.has(friend.id)}
                  name="friend_ids"
                  value={String(friend.id)}
                  checked={selectedFriendIds.has(friend.id)}
                  mix={on('change', (event) =>
                    toggleFriend(friend.id, (event.target as HTMLInputElement).checked),
                  )}
                >
                  {friend.label}
                </CheckboxOption>
              ))}
            </div>

            {totalPages > 1 && (
              <div mix={css({ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' })}>
                <Button
                  type="button"
                  disabled={clampedPage <= 1}
                  mix={on('click', () => setPage(Math.max(1, clampedPage - 1)))}
                >
                  ← Prev
                </Button>
                <span mix={css({ color: 'var(--muted)' })}>
                  Page {clampedPage} of {totalPages}
                </span>
                <Button
                  type="button"
                  disabled={clampedPage >= totalPages}
                  mix={on('click', () => setPage(Math.min(totalPages, clampedPage + 1)))}
                >
                  Next →
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }
}
