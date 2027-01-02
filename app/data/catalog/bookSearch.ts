// Book search across the two catalogs: which is asked first, and when the other is.
//
// Open Library leads. It holds one entry per book rather than one per printing, it
// says how many people have read each, and its results may be ranked and thinned
// (bookRelevance.ts). Google Books is the backup, for a book Open Library doesn't
// know, a misspelling it can't see past, and the spells when it answers nothing but
// 503s. One catalog's list is shown or the other's, never a mix: Google's branding
// guidelines forbid it.
//
// Picks are the exception, and ask Google first — see CatalogQuery.wantsOverview.

import { hasMatch } from './bookRelevance.ts'
import { plainBookQuery, searchGoogleBooks } from './googleBooks.ts'
import { searchOpenLibraryBooks, type OpenLibraryAnswer } from './openLibrary.ts'
import type { CatalogQuery } from './query.ts'
import type { TmdbSearchResult as CatalogSearchResult } from './tmdb.ts'
import { logger } from '../../log.ts'

const log = logger('catalog')

const describe = (result: CatalogSearchResult) => ({
  titles: [result.title],
  creators: result.creators ?? [],
  readers: result.popularity,
})

// An answer, or the error that stood in for one.
async function attempt(
  search: () => Promise<CatalogSearchResult[]>,
): Promise<{ results: CatalogSearchResult[]; error?: unknown }> {
  try {
    return { results: await search() }
  } catch (error) {
    return { results: [], error }
  }
}

export async function searchBooks(query: CatalogQuery): Promise<CatalogSearchResult[]> {
  if (query.wantsOverview) {
    // Nothing found is not the same as Google having answered: a key past its daily
    // quota is served HTTP 200 with no items. So an empty answer falls through too.
    const google = await attempt(() => searchGoogleBooks(query))
    if (google.results.length > 0) return google.results
    log.warn('Google Books gave nothing — asking Open Library', google.error ?? '')
    return (await searchOpenLibraryBooks(query)).results
  }

  const open = await attemptOpenLibrary(query)
  if (open.matched) return open.results

  log.warn(
    open.error
      ? 'Open Library failed — asking Google Books'
      : 'Open Library had no match — asking Google Books',
    open.error ?? '',
  )
  const google = await attempt(() => searchGoogleBooks(query))

  // An ISBN is its own match. Words have to be judged, so that Google's guess at a
  // misspelling doesn't displace Open Library's closest unless it is a better one.
  const googleMatched = query.isbn
    ? google.results.length > 0
    : hasMatch(plainBookQuery(query), google.results, describe)
  if (googleMatched || open.results.length === 0) {
    // Both came up empty and one of them only because it was down. "No results" would
    // be untrue, and would be cached as the answer.
    if (google.results.length === 0 && open.error) throw open.error
    return google.results
  }
  return open.results
}

async function attemptOpenLibrary(
  query: CatalogQuery,
): Promise<Pick<OpenLibraryAnswer, 'results' | 'matched'> & { error?: unknown }> {
  try {
    return await searchOpenLibraryBooks(query)
  } catch (error) {
    return { results: [], matched: false, error }
  }
}
