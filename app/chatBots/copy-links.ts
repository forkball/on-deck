import { catalogPageFor } from '../data/catalog/links.ts'
import type { Db } from '../data/db.ts'
import { appLink } from '../data/mail.ts'
import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import type { MediaItem } from '../data/schema.ts'
import { mediaTypeUiFor } from '../mediaTypes.ts'
import { linkedItemIds, loadItems, parseItemId, titleOf } from './log-picks.ts'
import type { ChatReply } from './reply.ts'

// Choosing which picks to copy the source links of. Discord asks in a form
// (discord-forms.ts); on Telegram it is the message below.

export const NO_LINKS = 'There are no links to copy here.'

// The picks linked to that have a page on the catalog they came from.
export async function copyableItems(db: Db, hrefs: string[]): Promise<MediaItem[]> {
  const items = await loadItems(db, linkedItemIds(hrefs))
  return items.filter((item) => catalogPageFor(item))
}

export function sourceLinks(items: MediaItem[]): string | undefined {
  return items.flatMap((item) => catalogPageFor(item)?.url ?? []).join('\n') || undefined
}

const COPY = 'copy'

// One message whose links change as titles are switched on and off. Each button
// carries the whole choice it leads to, one bit per title: "copy:5" is the
// first and third. Null when there is nothing to copy, or for another button.
export async function telegramCopyForm(db: Db, hrefs: string[], action?: string): Promise<ChatReply | null> {
  const [kind, bits] = action?.split(':') ?? [COPY]
  if (kind !== COPY) return null
  const items = await copyableItems(db, hrefs)
  if (items.length === 0) return null

  const all = 2 ** items.length - 1
  const chosen = action === undefined ? all : (parseItemId(bits) ?? 0) & all
  const isChosen = (index: number) => (chosen & (1 << index)) !== 0
  return {
    heading: 'Copy links',
    text: 'Press a title to add or remove it, then tap the links to copy them.',
    picks: items.map((item) => ({
      title: item.title,
      year: parseMediaMetadata(item.metadata).releaseYear,
      reason: '',
      href: appLink(mediaTypeUiFor(item.type).hrefs.show(item.id)),
    })),
    code: sourceLinks(items.filter((_, index) => isChosen(index))),
    buttons: [
      ...items.map((item, index) => ({
        label: `${isChosen(index) ? '✅' : '⬜'} ${titleOf(item)}`,
        action: `${COPY}:${chosen ^ (1 << index)}`,
      })),
      chosen === all
        ? { label: 'Remove all', action: `${COPY}:0` }
        : { label: 'Add all', action: `${COPY}:${all}` },
    ],
  }
}
