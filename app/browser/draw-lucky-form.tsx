import { clientEntry, css, on } from 'remix/component'

import { FriendPicker, membersInRun, newFriendSelection, type FriendOption } from './friend-picker.tsx'
import { Button } from '../ui/shared/form-controls.tsx'
import { card } from '../ui/shared/card.ts'

// Tells the shared `lucky` action which page a submission came from, so a
// failure re-renders that page rather than the general recommendations one.
// Exported for the controller to read back rather than repeating the literal.
export const LUCKY_PAGE_ORIGIN = 'lucky_page'

export type DrawLuckyFormProps = {
  friends: FriendOption[]
  viewerLoggedTypes: string[]
  mediaType: string
  // Singular noun for one of them — "movie", "TV show", "book", "game".
  itemNoun: string
  drawHref: string
  findPeopleHref: string
}

// The "who's this for" half of GenerateRecommendationsForm, on its own: a
// lucky draw reads no other lever, so the rest of that form has nothing here
// to skip past.
export const DrawLuckyForm = clientEntry<DrawLuckyFormProps>(import.meta.url, function DrawLuckyForm(handle) {
  let submitting = false
  const selection = newFriendSelection()

  return () => {
    const { friends, viewerLoggedTypes, mediaType, itemNoun, drawHref, findPeopleHref } = handle.props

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
            handle.update()
          }),
        ]}
      >
        <FriendPicker
          friends={friends}
          selection={selection}
          onChange={() => handle.update()}
          findPeopleHref={findPeopleHref}
        />

        <input type="hidden" name="mediaType" value={mediaType} />
        <input type="hidden" name="origin" value={LUCKY_PAGE_ORIGIN} />

        {blockedBy.length > 0 && (
          <p mix={css({ margin: 0, fontSize: '13px', color: 'var(--danger)' })}>
            {blockedBy.map((member) => member.label).join(', ')}{' '}
            {blockedBy.length === 1 && blockedBy[0].label === 'You' ? 'have' : 'has'} nothing {itemNoun}{' '}
            logged to draw from.
          </p>
        )}

        <Button type="submit" variant="primary" disabled={disabled} mix={css({ width: '100%' })}>
          {submitting ? 'Drawing…' : `🎲 Draw today's pick`}
        </Button>
      </form>
    )
  }
})
