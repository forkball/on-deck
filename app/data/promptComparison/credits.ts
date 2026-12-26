import { logger } from '../../log.ts'
import { getCatalogProvider } from '../catalog/provider.ts'
import { runBounded } from '../imports/csv.ts'
import type { MediaType, UserLogEntry } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'

const log = logger('comparison')

// TMDB is shared with everyone browsing, so this stays well under its limit.
const LOOKUPS_AT_ONCE = 4

// Search results carry no film or TV credits, so a title nobody has opened has
// none stored. Filled in for this comparison only, not saved.
export async function withCredits(entries: UserLogEntry[], mediaType: MediaType): Promise<UserLogEntry[]> {
  if (mediaType !== 'movie' && mediaType !== 'tv') return entries
  const provider = getCatalogProvider(mediaType)
  const missing = entries.flatMap(({ item }) =>
    item &&
    item.external_source === provider.sourceName &&
    parseMediaMetadata(item.metadata).enrichedAt == null
      ? [item]
      : [],
  )
  const filled = new Map<number, unknown>()
  await runBounded(missing, LOOKUPS_AT_ONCE, async (item) => {
    const found = await provider.getById(item.external_id).catch(() => null)
    if (!found) return
    const { creator, creators, cast } = found
    filled.set(item.id, { ...parseMediaMetadata(item.metadata), creator, creators, cast })
  })
  log.info(`credits: ${filled.size} of ${missing.length} looked up`)
  return entries.map((entry) =>
    entry.item && filled.has(entry.item.id)
      ? { ...entry, item: { ...entry.item, metadata: filled.get(entry.item.id) } }
      : entry,
  )
}
