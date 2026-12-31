// Whether the catalog entry a pick was matched to is the work the model meant.
import { mediaTypeUiFor } from '../../mediaTypes.ts'
import type { CatalogSearchResult } from '../catalog/provider.ts'
import type { MediaType } from '../mediaItems.ts'
import { normalizeTitle } from '../titles.ts'
import { logger } from '../../log.ts'
import { requestStructured } from './claude.ts'
import { GenerationError } from './errors.ts'
import { titlesMatchOutright, type Candidate } from './matching.ts'
import type { Pick } from './picks.ts'

const log = logger('generation')

// How far apart two works of one name have to be for a pick's year to say which
// was meant: the model is often a year out on when something was released.
const YEARS_APART = 2

// Whether a match is the pick beyond question: the same name and year, with nothing
// else of that name from around then. Never a book, whose printings all share its
// name, and never without an overview, which is what a stub entry lacks.
export function isCertainMatch(
  pick: Pick,
  match: CatalogSearchResult,
  matches: CatalogSearchResult[],
  mediaType: MediaType,
): boolean {
  if (mediaType === 'book' || !match.overview || match.releaseYear == null) return false
  if (normalizeTitle(pick.title) !== normalizeTitle(match.title)) return false
  if (Math.abs(match.releaseYear - pick.year) > 1) return false
  return !matches.some(
    (other) =>
      other.externalId !== match.externalId &&
      titlesMatchOutright(pick.title, other.title) &&
      (other.releaseYear == null || Math.abs(other.releaseYear - pick.year) <= YEARS_APART),
  )
}

// Each verdict carries the index of the entry it's about, so answers pair up by
// id rather than by position — a verdict list one short would otherwise slide
// every answer after it onto the wrong film.
//
// The schema can't pin the array's length: structured output only accepts 0 or
// 1 for minItems, and a larger one fails the request outright (`400 ...
// 'minItems' values other than 0 or 1 are not supported`). applyVerdicts is
// what holds the model to one verdict per entry.
const VERIFY_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    verdicts: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        additionalProperties: false,
        properties: {
          index: { type: 'number' as const },
          matches: { type: 'boolean' as const },
        },
        required: ['index', 'matches'],
      },
    },
  },
  required: ['verdicts'],
}

export interface PickVerdict {
  index: number
  matches: boolean
}

// Refuses anything it can't read unambiguously rather than filtering on a best
// guess: a verdict set that doesn't line up means we don't know which film each
// answer was about.
export function applyVerdicts(candidates: Candidate[], verdicts: PickVerdict[]): Candidate[] {
  if (!Array.isArray(verdicts)) throw mismatch(`verdicts came back as ${typeof verdicts}`)

  const byIndex = new Map<number, boolean>()

  for (const { index, matches } of verdicts) {
    if (!Number.isInteger(index) || index < 0 || index >= candidates.length) {
      throw mismatch(`verdict for entry ${index}, which wasn't among the ${candidates.length} asked about`)
    }
    if (byIndex.has(index)) throw mismatch(`two verdicts for entry ${index}`)
    byIndex.set(index, matches)
  }

  if (byIndex.size !== candidates.length) {
    throw mismatch(`${byIndex.size} of ${candidates.length} entries answered`)
  }

  return candidates.filter((_, index) => byIndex.get(index) === true)
}

// Two audiences: GenerationError carries a message to the waiting page (see
// errors.ts), and the detail that would only puzzle them goes to the log.
function mismatch(detail: string): GenerationError {
  log.warn(`verification mismatch: ${detail}`)
  return new GenerationError('Checking the picks came back incomplete — try generating again.')
}

// A same-title-same-year-different-film sails through titlesLikelyMatch, since
// only the plot can tell them apart. One batched call for all that need it, and
// none when every match is certain.
export async function verifyPicksAgainstOverviews(
  candidates: Candidate[],
  mediaType: MediaType = 'movie',
  check: typeof checkAgainstOverviews = checkAgainstOverviews,
): Promise<Candidate[]> {
  const doubtful = candidates.filter(({ certain }) => !certain)
  if (doubtful.length === 0) return candidates

  const confirmed = new Set(await check(doubtful, mediaType))
  return candidates.filter((candidate) => candidate.certain || confirmed.has(candidate))
}

async function checkAgainstOverviews(candidates: Candidate[], mediaType: MediaType): Promise<Candidate[]> {
  // From the registry — this prompt's whole job is telling similar entries
  // apart, so it has to name the catalog the entry actually came from.
  const { plural: noun, entryNoun, catalogName } = mediaTypeUiFor(mediaType)

  const items = candidates.map(({ pick, match }, index) => ({
    index,
    you_suggested: { title: pick.title, year: pick.year, your_reason: pick.reason },
    catalog_found: { title: match.title, year: match.releaseYear, overview: match.overview },
  }))

  const { verdicts } = await requestStructured<{ verdicts: PickVerdict[] }>('verify.model', {
    model: 'claude-sonnet-5-5',
    // Shared with the reasoning, as everywhere else. The verdicts themselves are
    // tiny — an index and a boolean each — but the judgement behind them is one
    // plot read against one title per entry.
    max_tokens: 6000,
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: VERIFY_SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content:
          `You previously suggested some ${noun} by title/year. For each one, we looked it up on ${catalogName} and found ` +
          `a specific ${entryNoun} — here's what ${catalogName} returned, described by its own title, year, and plot ` +
          `overview. Confirm whether the ${entryNoun} found is truly the same one you meant, not just a ` +
          `similarly- or identically-titled different one. Small title differences (translation, punctuation, ` +
          `"the" vs no "the") are fine as long as it's the same ${entryNoun}.\n\n${JSON.stringify(items, null, 2)}\n\n` +
          `Return one verdict per entry, each repeating that entry's "index" from above, with "matches" true ` +
          `only if the ${entryNoun} found is genuinely the one you meant. Every entry needs exactly one ` +
          `verdict — order doesn't matter, since the index is what pairs them up.`,
      },
    ],
  })
  return applyVerdicts(candidates, verdicts)
}
