// A book someone has logged, found again under another catalog's id.
//
// Search and imports meet Open Library's entry for a book first, while a log may
// hold Google Books' for the same one. Left alone, the book reads as unlogged and
// logging it makes a second entry.

import { loggedEditionsOf } from './editions.ts'
import type { Db } from '../db.ts'
import { listUserMediaLog } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'
import type { MediaItem } from '../schema.ts'

// What editions.ts compares books by.
export function bookCredit(item: MediaItem): { title: string; creators: string[] } {
  const { creators, creator } = parseMediaMetadata(item.metadata)
  // Rows from before the full list was stored have only the first.
  return { title: item.title, creators: creators.length ? creators : [creator ?? ''] }
}

export async function loadLoggedBooks(db: Db, userId: number): Promise<MediaItem[]> {
  const log = await listUserMediaLog(db, userId, { type: 'book' })
  return log.flatMap(({ item }) => item ?? [])
}

// The results with the member's own editions of them added at the end, for
// arrangeBookResults to fold in.
export async function withLoggedEditions(db: Db, userId: number, found: MediaItem[]): Promise<MediaItem[]> {
  if (found.length === 0) return found
  const held = new Set(found.map((item) => item.id))
  const others = (await loadLoggedBooks(db, userId)).filter((item) => !held.has(item.id))
  return [...found, ...loggedEditionsOf(found, others, bookCredit)]
}

// The entry to file a matched book under: the one already logged, when there is one.
export function loggedEditionOr(item: MediaItem, logged: MediaItem[]): MediaItem {
  return logged.find(({ id }) => id === item.id) ?? loggedEditionsOf([item], logged, bookCredit)[0] ?? item
}
