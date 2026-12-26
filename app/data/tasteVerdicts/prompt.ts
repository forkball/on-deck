import { createHash } from 'node:crypto'

import { castOf, creatorsOf, parseMediaMetadata } from '../mediaMetadata.ts'
import type { MediaType, UserLogEntry } from '../mediaItems.ts'
import { profilePromptRows, type TasteProfileSettings } from '../recommendations/tasteProfile.ts'
import type { TasteSummary } from '../recommendations/picks.ts'
import { TASTE_VERDICTS, type MediaItem } from '../schema.ts'
import { stripPublisherPromo } from '../catalog/blurb.ts'
import { normalizeName } from '../titles.ts'
import { ACTIVE_MEDIA_TYPES, mediaTypeUiFor } from '../../mediaTypes.ts'

export type TasteVerdictKind = (typeof TASTE_VERDICTS)[number]

// What the member reads as the headline, in their own second person.
export const TASTE_VERDICT_LABELS: Record<TasteVerdictKind, string> = {
  love: "You'll probably love it",
  like: "You'll likely enjoy it",
  mixed: 'Could go either way',
  skip: 'Probably not for you',
}

// Anything else is the model answering off the schema, or a row from a version
// of this list that has since changed: either way, not something to show.
export function parseTasteVerdict(value: unknown): TasteVerdictKind | null {
  return typeof value === 'string' && (TASTE_VERDICTS as readonly string[]).includes(value)
    ? (value as TasteVerdictKind)
    : null
}

// Enough to ground the answer without sending the whole log twice: the profile
// already summarises it, and these are the titles it summarised from.
const EXAMPLES_PER_SIDE = 15

// A synopsis past this says nothing more about whether someone will like it,
// and a book's can run to pages.
const OVERVIEW_LIMIT = 1500

// Enough of one person's work to show how it lands with them.
const TITLES_PER_PERSON = 8

// The log without the title being asked about: whatever they said about it is not
// evidence about it.
function otherEntries(log: UserLogEntry[], excludeItemId: number): UserLogEntry[] {
  return log.filter(({ item }) => item?.id !== excludeItemId)
}

// The member's clearest likes and dislikes, from the same rows (and so the same
// settings) the profile was written from.
export function tasteExamples(log: UserLogEntry[], settings: TasteProfileSettings, excludeItemId: number) {
  const rows = profilePromptRows(otherEntries(log, excludeItemId), settings)
  const liked = rows
    .filter((row) => row.rating != null && row.rating >= 4)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, EXAMPLES_PER_SIDE)
  const disliked = rows
    .filter(
      (row) =>
        row.disliked === true || row.status === 'not_interested' || (row.rating != null && row.rating <= 2),
    )
    .slice(0, EXAMPLES_PER_SIDE)
  return { liked, disliked }
}

export interface SharedPerson {
  name: string
  titles: { title: string; rating: number | null; disliked?: true }[]
}

// Who made or stars in the title being asked about, with what else of theirs the
// member has rated or disliked. Matched here over the whole log rather than left
// to the model, which sees only the examples above and has to recall who was in
// each. A title turned down untried says nothing about the people in it.
export function sharedPeople(
  log: UserLogEntry[],
  settings: TasteProfileSettings,
  item: MediaItem,
): SharedPerson[] {
  const entries = otherEntries(log, item.id)
  const byPerson = new Map<string, SharedPerson['titles']>()
  // The rows are the head of the entries, in the same order.
  profilePromptRows(entries, settings).forEach((row, index) => {
    const logged = entries[index].item
    if (!logged || (row.rating == null && row.disliked !== true)) return
    const meta = parseMediaMetadata(logged.metadata)
    for (const key of new Set([...creatorsOf(meta), ...castOf(meta)].map(normalizeName))) {
      const titles = byPerson.get(key) ?? []
      titles.push({ title: row.title, rating: row.rating, ...(row.disliked ? { disliked: true } : {}) })
      byPerson.set(key, titles)
    }
  })

  const meta = parseMediaMetadata(item.metadata)
  const people = new Map([...creatorsOf(meta), ...castOf(meta)].map((name) => [normalizeName(name), name]))
  // A name in a script normalizeName has no letters for, which would match every
  // other such name.
  people.delete('')
  return [...people].flatMap(([key, name]) => {
    const titles = byPerson.get(key)
    return titles ? [{ name, titles: titles.slice(0, TITLES_PER_PERSON) }] : []
  })
}

export interface VerdictOptions {
  // Whether the model is told who stars in the title and what else of theirs, and
  // of whoever made it, the member has rated. Off in the app until the comparison
  // at /admin/compare says it helps.
  people?: boolean
}

// The facts about the title the model is shown. Signed below, so a rematch or
// a detail lookup filling in more of them makes an old answer stale.
export function verdictItemFacts(
  item: MediaItem,
  mediaType: MediaType,
  { people = false }: VerdictOptions = {},
) {
  const meta = parseMediaMetadata(item.metadata)
  const cast = people ? castOf(meta) : []
  const overview =
    meta.overview && (mediaType === 'book' ? stripPublisherPromo(meta.overview) : meta.overview)
  return {
    title: item.title,
    year: meta.releaseYear,
    by: creatorsOf(meta),
    // Left out when there is none, which keeps the signature, and so the stored
    // answer, of every title that has no cast.
    ...(cast.length > 0 ? { cast } : {}),
    genres: meta.tags,
    series: [...new Set(meta.series)],
    overview: overview ? overview.slice(0, OVERVIEW_LIMIT) : null,
  }
}

export function itemSignature(facts: ReturnType<typeof verdictItemFacts>): string {
  return createHash('sha1').update(JSON.stringify(facts)).digest('hex')
}

export const VERDICT_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    verdict: { type: 'string' as const, enum: [...TASTE_VERDICTS] },
    reason: { type: 'string' as const },
  },
  required: ['verdict', 'reason'],
}

// The tastes a verdict was asked against, as taste_verdicts.source_types holds
// them: registry order, each once, so the same choice always stores and signs
// the same way however the form sent it.
export function normalizeSourceTypes(types: readonly string[]): MediaType[] {
  return ACTIVE_MEDIA_TYPES.filter((type) => types.includes(type))
}

export function serializeSourceTypes(types: readonly MediaType[]): string {
  return normalizeSourceTypes(types).join(',')
}

export function parseSourceTypes(value: string): MediaType[] {
  return normalizeSourceTypes(value.split(','))
}

// One signature over every profile the answer drew on, naming each one's type,
// so a different choice of tastes never reads as the same question.
export function sourcesSignature(sources: readonly { mediaType: MediaType; logSignature: string }[]): string {
  const parts = [...sources]
    .sort((a, b) => ACTIVE_MEDIA_TYPES.indexOf(a.mediaType) - ACTIVE_MEDIA_TYPES.indexOf(b.mediaType))
    .map(({ mediaType, logSignature }) => `${mediaType}:${logSignature}`)
  return createHash('sha1').update(parts.join('|')).digest('hex')
}

export interface VerdictSource {
  mediaType: MediaType
  profile: TasteSummary
  examples: ReturnType<typeof tasteExamples>
  people: SharedPerson[]
  // More of what their log says, sent only by the comparison at /admin/compare.
  evidence?: Record<string, string | string[]>
}

export function verdictSource(
  mediaType: MediaType,
  profile: TasteSummary,
  log: UserLogEntry[],
  settings: TasteProfileSettings,
  item: MediaItem,
  { people = false }: VerdictOptions = {},
): VerdictSource {
  return {
    mediaType,
    profile,
    examples: tasteExamples(log, settings, item.id),
    people: people ? sharedPeople(log, settings, item) : [],
  }
}

export interface VerdictPromptInput {
  // The title's own medium, which need not be one of the sources: "based on my
  // movie taste, would I like this book?"
  mediaType: MediaType
  sources: VerdictSource[]
  item: ReturnType<typeof verdictItemFacts>
}

function describeSource({ mediaType, profile, examples, people, evidence }: VerdictSource): string {
  const plural = mediaTypeUiFor(mediaType).plural
  return (
    `## Their taste in ${plural}, written from their log\n` +
    `${profile.summary}\n\n` +
    `Tags for what they like: ${profile.liked_tags.join(', ') || '(none)'}\n` +
    `Tags for what they don't: ${profile.disliked_tags.join(', ') || '(none)'}\n\n` +
    `${plural} they rated highly (ratings run 0.5 to 5):\n${JSON.stringify(examples.liked, null, 2)}\n\n` +
    `${plural} they disliked, rated low, or turned down without trying:\n` +
    JSON.stringify(examples.disliked, null, 2) +
    (people.length > 0
      ? `\n\nPeople behind the title below, with the ${plural} of theirs they've rated or disliked:\n` +
        JSON.stringify(people, null, 2)
      : '') +
    (evidence ? `\n\nMore from their log:\n${JSON.stringify(evidence, null, 2)}` : '')
  )
}

export function buildVerdictPrompt({ mediaType, sources, item }: VerdictPromptInput): string {
  const noun = mediaTypeUiFor(mediaType).singular
  // Said outright when it is so, or the model reads a film profile as having
  // nothing to say about a book.
  const crossesMedia = sources.some((source) => source.mediaType !== mediaType)
  const namesPeople = item.cast != null || sources.some((source) => source.people.length > 0)
  return (
    `Here is what one person's log says about their taste.\n\n` +
    `${sources.map(describeSource).join('\n\n')}\n\n` +
    `They are wondering whether they'd enjoy this ${noun}, which they haven't finished:\n` +
    `${JSON.stringify(item, null, 2)}\n\n` +
    (crossesMedia
      ? `They chose which of their tastes to judge it by, and not all of it is about ${mediaTypeUiFor(mediaType).plural}: ` +
        `read across from what they love and dislike elsewhere — themes, tone, pace, style — rather ` +
        `than treating a different medium as no evidence.\n\n`
      : '') +
    `Judge how likely they are to enjoy it, from what's above and what you know of the ${noun}. ` +
    (namesPeople
      ? `Who made it or stars in it counts only where the titles above show how that person's work lands ` +
        `with them: several rated alike is real evidence, one is a hint, and neither outweighs a ${noun} ` +
        `that is otherwise wrong for them. Don't bring up anyone else in the reason. `
      : '') +
    `Answer "love" for a strong match, "like" for a probable one, "mixed" when it pulls both ways ` +
    `or there's too little to go on, and "skip" when it runs against their taste. ` +
    `Then give the reason in two or three sentences, speaking to them as "you": name the ` +
    `specific things in their taste it meets or misses, and the titles above it resembles. ` +
    `Don't recap the plot, and don't invent facts about the ${noun} or about them.`
  )
}
