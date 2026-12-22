// Asks whether themes and people make better recommendations, before either is
// built into them. Writes one member's profile and picks both ways: from today's
// prompt, and from the same prompt plus what stands out in their log.
//
// Changes nothing the member would notice: no profile, run or catalog row is
// written, and no daily allowance is spent.

import { randomInt } from 'node:crypto'

import { mediaTypeUiFor } from '../../mediaTypes.ts'
import { logger } from '../../log.ts'
import { getCatalogProvider } from '../catalog/provider.ts'
import type { MediaType, UserLogEntry } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'
import { requestStructured } from '../recommendations/claude.ts'
import { GenerationError } from '../recommendations/errors.ts'
import { buildExclusions } from '../recommendations/exclusions.ts'
import { TARGET_COUNT } from '../recommendations/generate.ts'
import { requestPicks, toTasteSummary, type Pick } from '../recommendations/picks.ts'
import {
  buildProfilePrompt,
  profilePromptRows,
  requestProfile,
  type TasteProfileSettings,
} from '../recommendations/tasteProfile.ts'
import { sameWorkKey } from '../titles.ts'
import type { PickDetails } from './details.ts'
import { averageSharedTitles, type SharedTitles } from './overlap.ts'
import { breakDownGenres, describeSignals, findSignals } from './signals.ts'
import { choiceTagsFor, vocabularyFor } from './vocabulary.ts'

const log = logger('comparison')

export const ROUNDS = 3

const TAG_BATCH = 20
const MODEL_CALLS_AT_ONCE = 6
// TMDB is shared with everyone browsing, so this stays well under its limit.
const LOOKUPS_AT_ONCE = 4
const OVERVIEW_LIMIT = 600

export interface ComparisonPick {
  title: string
  year: number
  reason: string
  creator?: string
  // Absent until looked up; null when the catalog doesn't have it.
  details?: PickDetails | null
}

export interface ComparisonSide {
  summary: string
  picks: ComparisonPick[]
}

export interface ComparisonRound {
  today: ComparisonSide
  withSignals: ComparisonSide
  // Which list the new prompt's picks are shown as, drawn per round.
  newIs: 'A' | 'B'
}

export interface ComparisonResult {
  entries: number
  tagged: number
  signals: {
    // Absent on a comparison made before genres were broken down.
    within_genres?: string[]
    above_their_average: string[]
    below_their_average: string[]
  }
  // Shown so a wrong tag can be spotted. Absent on an older comparison.
  tags?: { title: string; tags: string[] }[]
  sharedTitles: SharedTitles
  rounds: ComparisonRound[]
}

export interface ComparisonInput {
  label: string
  mediaType: MediaType
  settings: TasteProfileSettings
  log: UserLogEntry[]
  // Tags from an earlier comparison, added to in place.
  tags: Map<number, string[]>
  onTags: () => Promise<void>
  onProgress: (progress: string) => Promise<void>
}

async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values()
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const item of queue) await work(item)
    }),
  )
}

// Search results carry no film or TV credits, so a title nobody has opened has
// none stored. Used for this comparison only.
async function withCredits(entries: UserLogEntry[], mediaType: MediaType): Promise<UserLogEntry[]> {
  if (mediaType !== 'movie' && mediaType !== 'tv') return entries
  const provider = getCatalogProvider(mediaType)
  const filled = new Map<number, unknown>()
  const missing = entries.flatMap(({ item }) =>
    item &&
    item.external_source === provider.sourceName &&
    parseMediaMetadata(item.metadata).enrichedAt == null
      ? [item]
      : [],
  )
  await inParallel(missing, LOOKUPS_AT_ONCE, async (item) => {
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

const TAGS_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['results'],
  properties: {
    results: {
      type: 'array' as const,
      items: {
        type: 'object' as const,
        additionalProperties: false,
        required: ['id', 'known', 'tags'],
        properties: {
          id: { type: 'integer' as const },
          known: { type: 'boolean' as const },
          tags: { type: 'array' as const, items: { type: 'string' as const } },
        },
      },
    },
  },
}

// Google Books answers a search with the top-level category only ("Fiction"), so
// most books arrive with no genre to look inside.
function needsGenres(mediaType: MediaType): boolean {
  return mediaType === 'book'
}

function allowedTags(mediaType: MediaType): Record<string, readonly string[]> {
  return {
    ...(needsGenres(mediaType) ? { genre: getCatalogProvider(mediaType).genres } : {}),
    ...vocabularyFor(mediaType),
  }
}

// The titles alone, never what the member said about them: a tag describes the
// work, whoever logged it.
async function tagBatch(batch: NonNullable<UserLogEntry['item']>[], mediaType: MediaType) {
  const titles = batch.map((item) => {
    const meta = parseMediaMetadata(item.metadata)
    return {
      id: item.id,
      title: item.title,
      year: meta.releaseYear,
      by: meta.creator,
      genres: meta.tags,
      description: meta.overview?.slice(0, OVERVIEW_LIMIT) ?? null,
    }
  })
  const { results } = await requestStructured<{ results: { id: number; known: boolean; tags: string[] }[] }>(
    'compare.tags',
    {
      model: 'claude-sonnet-5-5',
      max_tokens: 12000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: TAGS_SCHEMA } },
      messages: [
        {
          role: 'user',
          content:
            `Tag each of these ${mediaTypeUiFor(mediaType).plural} using only the tags listed below, spelled ` +
            `exactly as they are. Usually 6 to 12 each, across the groups: themes, mood and style only where ` +
            `central to it, every subgenre that fits, and craft for how it is made. Descriptions rarely mention ` +
            `craft, so use what you know of the ${mediaTypeUiFor(mediaType).singular} itself, and leave a craft ` +
            `tag off when you aren't sure.` +
            (needsGenres(mediaType) ? ` Always include at least one genre.` : '') +
            ` Return every id once. If you don't recognise a title and its description is missing or too thin ` +
            `to judge from, set "known" to false and return no tags; don't guess from the title.\n\n` +
            `Tags:\n${JSON.stringify(allowedTags(mediaType))}\n\n${JSON.stringify(titles, null, 2)}`,
        },
      ],
    },
  )
  const ids = new Set(batch.map((item) => item.id))
  const allowed = new Set(Object.values(allowedTags(mediaType)).flat())
  const unlisted = results.flatMap((result) => result.tags.filter((tag) => !allowed.has(tag)))
  if (unlisted.length > 0) log.warn(`dropped tags that aren't on the list: ${unlisted.join(', ')}`)
  return results
    .filter((result) => ids.has(result.id))
    .map((result) => ({ ...result, tags: result.tags.filter((tag) => allowed.has(tag)) }))
}

async function tagTitles(entries: UserLogEntry[], input: ComparisonInput): Promise<void> {
  const { tags, mediaType, onTags, onProgress } = input
  const untagged = entries.flatMap(({ item }) => (item && !tags.has(item.id) ? [item] : []))
  const batches = Array.from({ length: Math.ceil(untagged.length / TAG_BATCH) }, (_, i) =>
    untagged.slice(i * TAG_BATCH, (i + 1) * TAG_BATCH),
  )
  let done = 0
  let failed = 0

  await inParallel(batches, MODEL_CALLS_AT_ONCE, async (batch) => {
    try {
      for (const { id, known, tags: found } of await tagBatch(batch, mediaType))
        tags.set(id, known ? found : [])
    } catch (error) {
      failed += batch.length
      log.warn('a tagging batch failed', error)
      return
    }
    done += batch.length
    await onTags()
    await onProgress(`Tagging titles: ${done} of ${untagged.length}`)
  })

  // A few gaps only thin the signals out; many would test something else.
  if (failed > untagged.length / 5) {
    throw new GenerationError(
      `${failed} of ${untagged.length} titles couldn't be tagged. Start again: finished ones are kept.`,
    )
  }
}

export async function compareProfiles(input: ComparisonInput): Promise<ComparisonResult> {
  const { label, mediaType, settings, tags, onProgress } = input

  // The member's limit covers the signals as well as the rows.
  const scoped = settings.logLimit == null ? input.log : input.log.slice(0, settings.logLimit)
  await onProgress('Looking up credits')
  const entries = await withCredits(scoped, mediaType)
  await onProgress('Tagging titles')
  await tagTitles(entries, input)

  const signals = describeSignals(
    findSignals(entries, tags),
    breakDownGenres(entries, tags, {
      genres: new Set(getCatalogProvider(mediaType).genres),
      choiceTags: choiceTagsFor(mediaType),
    }),
  )
  if (!signals) {
    throw new GenerationError(
      'Nothing stands out in this log, so both lists would come from the same prompt.',
    )
  }

  await onProgress('Writing profiles and choosing picks')
  const today = buildProfilePrompt(profilePromptRows(entries, settings), mediaType, settings)
  const withSignals =
    `${today}\n\nCounted across the entries above, this is what they choose and rate highly within each genre, ` +
    `and what they rate above and below their own average overall. Use it for patterns the titles alone don't ` +
    `show, and be specific in the summary about which kinds of each genre they go for. People are clues to a sensibility, not the taste itself, ` +
    `and cast is the weakest clue here:\n${JSON.stringify(signals, null, 2)}`

  const { titles: excluded } = buildExclusions([input.log])
  const logged = new Set(input.log.map(({ item }) => sameWorkKey(item?.title ?? '')))

  async function runSide(prompt: string, extra: object): Promise<ComparisonSide> {
    const profile = await requestProfile(prompt)
    const member = { label, ...toTasteSummary(profile), ...extra }
    const { picks } = await requestPicks([member], excluded, {}, mediaType, [mediaType])
    return {
      summary: profile.summary,
      picks: picks
        .filter((pick: Pick) => !logged.has(sameWorkKey(pick.title)))
        .slice(0, TARGET_COUNT)
        .map(({ title, year, reason, creator }) => ({ title, year, reason, creator })),
    }
  }

  const rounds = await Promise.all(
    Array.from({ length: ROUNDS }, async (): Promise<ComparisonRound> => {
      const [before, after] = await Promise.all([
        runSide(today, {}),
        runSide(withSignals, {
          stands_out: signals,
          stands_out_note:
            'Within a genre, match the kinds they choose and rate highly, not just the genre. ' +
            'People are clues to a sensibility: do not fill the list with these people’s other work.',
        }),
      ])
      return { today: before, withSignals: after, newIs: randomInt(2) === 0 ? 'A' : 'B' }
    }),
  )

  const titlesOf = (side: 'today' | 'withSignals') =>
    rounds.map((round) => round[side].picks.map((pick) => pick.title))
  return {
    entries: entries.length,
    tagged: entries.filter(({ item }) => item && (tags.get(item.id)?.length ?? 0) > 0).length,
    signals,
    tags: entries
      .flatMap(({ item }) => (item ? [{ title: item.title, tags: tags.get(item.id) ?? [] }] : []))
      .toSorted((a, b) => a.title.localeCompare(b.title)),
    sharedTitles: averageSharedTitles(titlesOf('today'), titlesOf('withSignals')),
    rounds,
  }
}
