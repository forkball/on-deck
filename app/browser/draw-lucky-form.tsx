import { clientEntry, css, on } from 'remix/component'

import {
  FriendPicker,
  membersInRun,
  newFriendSelection,
  nothingToDrawFrom,
  type FriendOption,
} from './friend-picker.tsx'
import { Button } from '../ui/shared/form-controls.tsx'
import { card } from '../ui/shared/card.ts'

export type DrawLuckyFormProps = {
  friends: FriendOption[]
  viewerLoggedTypes: string[]
  mediaType: string
  // "movies", "TV shows", "books", "games".
  pluralNoun: string
  drawHref: string
  findPeopleHref: string
}

export const DrawLuckyForm = clientEntry<DrawLuckyFormProps>(import.meta.url, function DrawLuckyForm(handle) {
  let submitting = false
  const selection = newFriendSelection()

  return () => {
    const { friends, viewerLoggedTypes, mediaType, pluralNoun, drawHref, findPeopleHref } = handle.props

    const members = membersInRun(selection, friends, viewerLoggedTypes)
    const blockedBy = members.filter((member) => !member.loggedTypes.includes(mediaType))
    const noFriendsPicked = selection.mode === 'group' && members.length === 1
    const disabled = submitting || noFriendsPicked || blockedBy.length > 0

    return (
      <form
        method="post"
        action={drawHref}
        mix={[
          css({
            display: 'flex',
            flexDirection: 'column',
            gap: '20px',
            width: '100%',
            ...card({ padding: 'roomy' }),
          }),
          on('submit', () => {
            submitting = true
            void handle.update()
          }),
        ]}
      >
        <FriendPicker
          friends={friends}
          selection={selection}
          onChange={() => void handle.update()}
          findPeopleHref={findPeopleHref}
        />

        <input type="hidden" name="mediaType" value={mediaType} />

        {blockedBy.length > 0 && (
          <p mix={css({ margin: 0, fontSize: '13px', color: 'var(--danger)' })}>
            {nothingToDrawFrom(blockedBy, pluralNoun)}
          </p>
        )}

        <Button type="submit" variant="primary" disabled={disabled} mix={css({ width: '100%' })}>
          {submitting ? 'Drawing…' : "Draw today's pick"}
        </Button>
      </form>
    )
  }
})
