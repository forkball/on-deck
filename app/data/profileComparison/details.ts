import type { MediaType } from '../mediaItems.ts'
import { stripPublisherPromo } from '../catalog/blurb.ts'
import {
  chooseMatch,
  searchForPicks,
  withOverviews,
  type CatalogSearch,
} from '../recommendations/matching.ts'
import type { Pick } from '../recommendations/picks.ts'
import type { ComparisonResult, ComparisonPick } from './compare.ts'

// What the catalog says a pick is, so someone can judge a title they have never
// heard of. The same source for both lists, so it can't hint at which is which.
export interface PickDetails {
  posterUrl: string | null
  genres: string[]
  overview: string | null
}

const keyOf = (pick: ComparisonPick) => `${pick.title.toLowerCase()}|${pick.year}`

function allPicks(result: ComparisonResult): ComparisonPick[] {
  return result.rounds.flatMap(({ today, withSignals }) => [...today.picks, ...withSignals.picks])
}

export function needsDetails(result: ComparisonResult): boolean {
  return allPicks(result).some((pick) => pick.details === undefined)
}

// Null details is an answer: the catalog has nothing by that name. The rounds
// repeat titles, so each is looked up once.
export async function withDetails(
  result: ComparisonResult,
  mediaType: MediaType,
  search?: CatalogSearch,
): Promise<ComparisonResult> {
  const unique = [...new Map(allPicks(result).map((pick) => [keyOf(pick), pick])).values()]
  const asPicks: Pick[] = unique.map(({ title, year, reason, creator }) => ({ title, year, reason, creator }))
  const matches = await searchForPicks(mediaType, asPicks, new Map(), search)
  const found = asPicks.flatMap((pick, index) => {
    const match = chooseMatch(pick, matches[index], mediaType)
    return match ? [{ pick, match }] : []
  })
  const details = new Map<string, PickDetails>()
  for (const { pick, match } of await withOverviews(found, mediaType)) {
    details.set(keyOf(pick), {
      posterUrl: match.posterUrl,
      genres: match.tags,
      overview: match.overview && mediaType === 'book' ? stripPublisherPromo(match.overview) : match.overview,
    })
  }

  const fill = (picks: ComparisonPick[]) =>
    picks.map((pick) => ({ ...pick, details: details.get(keyOf(pick)) ?? null }))
  return {
    ...result,
    rounds: result.rounds.map((round) => ({
      ...round,
      today: { ...round.today, picks: fill(round.today.picks) },
      withSignals: { ...round.withSignals, picks: fill(round.withSignals.picks) },
    })),
  }
}
