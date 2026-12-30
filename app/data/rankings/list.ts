import { parseMediaType, type ActiveMediaType } from '../../mediaTypes.ts'
import { getCatalogProvider, upsertCatalogItem } from '../catalog/provider.ts'
import type { Db } from '../db.ts'
import { mediaItems, type MediaItem } from '../schema.ts'
import { logger } from '../../log.ts'

const log = logger('ranking')

export interface ListedTitle {
  type: ActiveMediaType
  externalId: string
}

// "movie:603", as the form posts a title: the medium, then the catalog's id,
// which may have a colon of its own. Repeats are dropped.
export function parseListedTitles(values: readonly string[]): ListedTitle[] {
  return [...new Set(values)].flatMap((value) => {
    const split = value.indexOf(':')
    const type = parseMediaType(value.slice(0, Math.max(0, split)))
    const externalId = value.slice(split + 1).trim()
    return type && externalId ? [{ type, externalId }] : []
  })
}

// The catalog entries behind a posted list, in its order. A title the catalog
// has no answer for is left out.
export async function loadListedItems(db: Db, titles: ListedTitle[]): Promise<MediaItem[]> {
  const items = await Promise.all(titles.map((title) => loadListedItem(db, title)))
  const found = items.filter((item): item is MediaItem => item !== null)
  return [...new Map(found.map((item) => [item.id, item])).values()]
}

// Asks the catalog only about a title nobody has looked at before.
async function loadListedItem(db: Db, { type, externalId }: ListedTitle): Promise<MediaItem | null> {
  const provider = getCatalogProvider(type)
  const known = await db.findOne(mediaItems, {
    where: { type, external_source: provider.sourceName, external_id: externalId },
  })
  if (known) return known
  try {
    const result = await provider.getById(externalId)
    return result && (await upsertCatalogItem(db, type, result, true))
  } catch (error) {
    log.warn(`${type} ${externalId} could not be looked up`, error)
    return null
  }
}
