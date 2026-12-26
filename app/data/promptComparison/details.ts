import { stripPublisherPromo } from '../catalog/blurb.ts'
import type { MediaType } from '../mediaItems.ts'
import {
  chooseMatch,
  searchForPicks,
  withOverviews,
  type CatalogSearch,
} from '../recommendations/matching.ts'
import type { Pick } from '../recommendations/picks.ts'

// What the catalog says a pick is, so someone can judge a title they have never
// heard of. The same source for both lists, so it can't hint at which is which.
export interface PickDetails {
  posterUrl: string | null
  genres: string[]
  overview: string | null
}

export const pickKey = (pick: { title: string; year: number }) => `${pick.title.toLowerCase()}|${pick.year}`

// By pickKey. The rounds repeat titles, so each is looked up once; one the
// catalog doesn't have is absent.
export async function lookUpPicks(
  picks: Pick[],
  mediaType: MediaType,
  search?: CatalogSearch,
): Promise<Map<string, PickDetails>> {
  const unique = [...new Map(picks.map((pick) => [pickKey(pick), pick])).values()]
  const matches = await searchForPicks(mediaType, unique, new Map(), search)
  const found = unique.flatMap((pick, index) => {
    const match = chooseMatch(pick, matches[index], mediaType)
    return match ? [{ pick, match }] : []
  })
  return new Map(
    (await withOverviews(found, mediaType)).map(({ pick, match }) => [
      pickKey(pick),
      {
        posterUrl: match.posterUrl,
        genres: match.tags,
        overview:
          match.overview && mediaType === 'book' ? stripPublisherPromo(match.overview) : match.overview,
      },
    ]),
  )
}
