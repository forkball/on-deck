import type { Db } from '../data/db.ts'
import type { User } from '../data/schema.ts'
import { parseInteractionStatus, statusOptionsFor } from '../interactionStatus.ts'
import { parseMediaType } from '../mediaTypes.ts'
import {
  linkedItemIds,
  loadItems,
  logEntries,
  parseItemId,
  RATING_CHOICES,
  saveToLog,
  titleOf,
} from './log-picks.ts'
import type { ChatButton, ChatReply } from './reply.ts'

// Telegram has no pop-up forms, so this is one message that changes in place as
// its buttons are pressed, sent where only the member sees it. It lists every
// pick, which is also how a press knows what they were.
//
//   list                  every title, to choose one
//   pick:<item>           how to log it
//   log:<item>:<status>   logs it, then asks for a rating once it is finished
//   rate:<item>:<rating>  rates it, and goes back to the list
//   done                  takes the buttons off

const LIST: ChatButton = { label: 'Back', action: 'list' }

// What the form says after a press. Null for a button that isn't one of its
// own, or a message with no picks that can be logged.
export async function telegramLogForm(
  db: Db,
  user: User,
  hrefs: string[],
  action = 'list',
): Promise<ChatReply | null> {
  const items = await loadItems(db, linkedItemIds(hrefs))
  if (items.length === 0) return null

  const [kind, itemId, value] = action.split(':')
  const say = async (text: string, buttons?: ChatButton[]): Promise<ChatReply> => ({
    heading: 'Log your picks',
    text,
    picks: await logEntries(db, user, items),
    buttons,
  })
  const list = () =>
    say('Press a title to log it.', [
      ...items.map((item) => ({ label: titleOf(item), action: `pick:${item.id}` })),
      { label: 'Done', action: 'done' },
    ])
  if (kind === 'list') return list()
  if (kind === 'done') return say('')

  const item = items.find(({ id }) => id === parseItemId(itemId))
  const type = parseMediaType(item?.type)
  if (!item || !type) return null

  if (kind === 'pick') {
    const statuses = statusOptionsFor(type).map((option) => ({
      label: option.label,
      action: `log:${item.id}:${option.value}`,
    }))
    return say(`Log ${titleOf(item)} as what?`, [...statuses, LIST])
  }

  if (kind === 'log') {
    const status = parseInteractionStatus(value)
    if (!status) return null
    await saveToLog(db, user, item.id, status)
    if (status !== 'consumed') return list()
    const ratings = RATING_CHOICES.map((rating) => ({
      label: rating.label,
      action: `rate:${item.id}:${rating.value}`,
    }))
    return say(`How was ${titleOf(item)}?`, [...ratings, { ...LIST, label: 'Skip' }])
  }

  if (kind === 'rate' && RATING_CHOICES.some((rating) => rating.value === value)) {
    await saveToLog(db, user, item.id, 'consumed', value)
    return list()
  }
  return null
}
