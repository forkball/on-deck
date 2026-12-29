import { inList } from 'remix/data-table'

import type { Db } from '../data/db.ts'
import { appLink } from '../data/mail.ts'
import {
  DISLIKED_INPUT_VALUE,
  getUserInteractionForItem,
  getUserInteractionsForItems,
  logInteraction,
  parseRatingSubmission,
  updateInteraction,
  type InteractionStatus,
} from '../data/mediaItems.ts'
import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import {
  INTERACTION_SOURCES,
  mediaItems,
  type MediaItem,
  type User,
  type UserMediaInteraction,
} from '../data/schema.ts'
import { statusLabel } from '../interactionStatus.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, mediaTypeUiFor } from '../mediaTypes.ts'
import { isOnDeck } from './presses.ts'
import type { ChatPick } from './reply.ts'

// Logging picks from a chat, whichever platform's form was filled in.

export const NO_PICKS = 'There are no picks to log here.'

const RATINGS = ['5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1', '0.5', DISLIKED_INPUT_VALUE]

const ratingLabel = (value: string): string => (value === DISLIKED_INPUT_VALUE ? 'Not for me' : `${value}★`)

export const RATING_CHOICES = RATINGS.map((value) => ({ value, label: ratingLabel(value) }))

// The titles whose On Deck pages are linked to, in the order they are listed.
export function linkedItemIds(hrefs: string[]): number[] {
  return hrefs.filter(isOnDeck).flatMap((href) => {
    const { pathname } = new URL(href)
    const id = parseItemId(pathname.split('/').at(-1))
    return id != null && ACTIVE_MEDIA_TYPES.some((type) => MEDIA_TYPE_UI[type].hrefs.show(id) === pathname)
      ? [id]
      : []
  })
}

export function parseItemId(value: string | undefined): number | null {
  return value && /^\d{1,9}$/.test(value) ? Number(value) : null
}

// In the order asked for.
export async function loadItems(db: Db, ids: number[]): Promise<MediaItem[]> {
  if (ids.length === 0) return []
  const items = await db.findMany(mediaItems, { where: inList('id', ids) })
  return items.toSorted((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
}

// A title already logged is edited, which keeps the day it was finished: a
// rating given a week later doesn't move it.
export async function saveToLog(
  db: Db,
  user: User,
  itemId: number,
  status: InteractionStatus,
  rating?: string,
): Promise<void> {
  const entry = { status, ...(rating === undefined ? {} : parseRatingSubmission(rating)) }
  const logged = await getUserInteractionForItem(db, user.id, itemId)
  if (logged) await updateInteraction(db, logged.id, user.id, entry)
  else await logInteraction(db, user.id, itemId, { ...entry, source: INTERACTION_SOURCES.manual })
}

export function titleOf(item: MediaItem): string {
  const { releaseYear } = parseMediaMetadata(item.metadata)
  return releaseYear == null ? item.title : `${item.title} (${releaseYear})`
}

function describeEntry(item: MediaItem, entry: UserMediaInteraction | undefined): string {
  if (!entry) return 'Not in your log'
  const rating = entry.disliked ? DISLIKED_INPUT_VALUE : entry.rating != null && String(Number(entry.rating))
  return [statusLabel(entry.status, item.type), rating && ratingLabel(rating)].filter(Boolean).join(', ')
}

// Each title with where it stands in the member's log.
export async function logEntries(db: Db, user: User, items: MediaItem[]): Promise<ChatPick[]> {
  const logged = await getUserInteractionsForItems(
    db,
    user.id,
    items.map(({ id }) => id),
  )
  return items.map((item) => ({
    title: item.title,
    year: parseMediaMetadata(item.metadata).releaseYear,
    reason: describeEntry(item, logged.get(item.id)),
    href: appLink(mediaTypeUiFor(item.type).hrefs.show(item.id)),
  }))
}
