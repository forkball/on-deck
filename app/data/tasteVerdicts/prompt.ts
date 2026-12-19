import { createHash } from 'node:crypto'

import { parseMediaMetadata } from '../mediaMetadata.ts'
import type { MediaType, UserLogEntry } from '../mediaItems.ts'
import {
  profilePromptRows,
  type TasteProfileData,
  type TasteProfileSettings,
} from '../recommendations/tasteProfile.ts'
import { TASTE_VERDICTS, type MediaItem } from '../schema.ts'
import { stripPublisherPromo } from '../catalog/blurb.ts'
import { mediaTypeUiFor } from '../../mediaTypes.ts'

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

// The member's clearest likes and dislikes, from the same rows (and so the same
// settings) the profile was written from. The title being asked about is left
// out: whatever they said about it is not evidence about it.
export function tasteExamples(log: UserLogEntry[], settings: TasteProfileSettings, excludeItemId: number) {
  const rows = profilePromptRows(
    log.filter(({ item }) => item?.id !== excludeItemId),
    settings,
  )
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

// The facts about the title the model is shown. Signed below, so a rematch or
// a detail lookup filling in more of them makes an old answer stale.
export function verdictItemFacts(item: MediaItem, mediaType: MediaType) {
  const meta = parseMediaMetadata(item.metadata)
  const overview =
    meta.overview && (mediaType === 'book' ? stripPublisherPromo(meta.overview) : meta.overview)
  return {
    title: item.title,
    year: meta.releaseYear,
    by: meta.creators.length ? meta.creators : meta.creator ? [meta.creator] : [],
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

export interface VerdictPromptInput {
  mediaType: MediaType
  profile: TasteProfileData & { summary: string }
  examples: ReturnType<typeof tasteExamples>
  item: ReturnType<typeof verdictItemFacts>
}

export function buildVerdictPrompt({ mediaType, profile, examples, item }: VerdictPromptInput): string {
  const noun = mediaTypeUiFor(mediaType).singular
  return (
    `Here is a summary of one person's taste in ${mediaTypeUiFor(mediaType).plural}, written from their log:\n` +
    `${profile.summary}\n\n` +
    `Tags for what they like: ${profile.liked_tags.join(', ') || '(none)'}\n` +
    `Tags for what they don't: ${profile.disliked_tags.join(', ') || '(none)'}\n\n` +
    `Some they rated highly (ratings run 0.5 to 5):\n${JSON.stringify(examples.liked, null, 2)}\n\n` +
    `Some they disliked, rated low, or turned down without trying:\n` +
    `${JSON.stringify(examples.disliked, null, 2)}\n\n` +
    `They are wondering whether they'd enjoy this ${noun}, which they haven't finished:\n` +
    `${JSON.stringify(item, null, 2)}\n\n` +
    `Judge how likely they are to enjoy it, from what's above and what you know of the ${noun}. ` +
    `Answer "love" for a strong match, "like" for a probable one, "mixed" when it pulls both ways ` +
    `or there's too little to go on, and "skip" when it runs against their taste. ` +
    `Then give the reason in two or three sentences, speaking to them as "you": name the ` +
    `specific things in their taste it meets or misses, and the titles above it resembles. ` +
    `Don't recap the plot, and don't invent facts about the ${noun} or about them.`
  )
}
