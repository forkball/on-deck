// Asks what makes better picks, and better answers to "Would I like this?",
// before it is built in. Each round asks today's way and again with the chosen
// levers pulled (levers.ts).
//
// No answer, run or allowance of the member's is touched. A taste profile that
// has fallen behind their log is rewritten, as any run would.

import { randomInt } from 'node:crypto'

import { mediaTypeUiFor } from '../../mediaTypes.ts'
import { logger } from '../../log.ts'
import type { Db } from '../db.ts'
import type { MediaType, UserLogEntry } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'
import { GenerationError } from '../recommendations/errors.ts'
import { buildExclusions } from '../recommendations/exclusions.ts'
import {
  requestPicks,
  toTasteSummary,
  type MemberProfile,
  type Pick,
  type PicksSettings,
} from '../recommendations/picks.ts'
import { TARGET_COUNT } from '../recommendations/tally.ts'
import {
  ensureTasteProfile,
  profileSettingsFor,
  type TasteProfileSettings,
} from '../recommendations/tasteProfile.ts'
import type { User } from '../schema.ts'
import { verdictItemFacts, verdictSource, type TasteVerdictKind } from '../tasteVerdicts/prompt.ts'
import { requestVerdict } from '../tasteVerdicts/verdicts.ts'
import { sameWorkKey } from '../titles.ts'
import { displayLabel } from '../users.ts'
import { withCredits } from './credits.ts'
import { lookUpPicks, pickKey, type PickDetails } from './details.ts'
import { evidenceFor, LEVERS, picksSettingsFor, type Evidence, type Lever } from './levers.ts'
import { judgedValue } from './standouts.ts'

const log = logger('comparison')

const VERDICT_ROUNDS = 8
const PICKS_ROUNDS = 3

export type ComparisonKind = 'verdict' | 'picks'

interface Round<Side> {
  changed: Side
  today: Side
  // Which of the two the changed one is shown as, drawn per round.
  changedIs: 'A' | 'B'
}

export interface VerdictSide {
  verdict: TasteVerdictKind
  reason: string
}

export interface VerdictRound extends Round<VerdictSide> {
  title: string
  year: number | null
  posterUrl: string | null
  // What they gave it. Null is a dislike without a number.
  rating: number | null
  inCommon: string[]
}

export interface ComparisonPick {
  title: string
  year: number
  reason: string
  // Null when the catalog doesn't have it.
  details: PickDetails | null
}

export type PicksRound = Round<ComparisonPick[]>

export type ComparisonResult =
  | { kind: 'verdict'; rounds: VerdictRound[] }
  | { kind: 'picks'; added: Evidence['shown']; rounds: PicksRound[] }

export interface ComparisonChoice {
  kind: ComparisonKind
  mediaType: MediaType
  // A verdict comparison is always of people.
  levers: Lever[]
}

interface ComparisonInput extends ComparisonChoice {
  db: Db
  user: User
  onProgress: (progress: string) => Promise<void>
}

const drawSide = () => (randomInt(2) === 0 ? 'A' : 'B')

// One failed call costs its own round, not the calls the others have paid for.
async function finishedRounds<T>(rounds: Promise<T>[]): Promise<T[]> {
  const settled = await Promise.allSettled(rounds)
  const finished = settled.flatMap((round) => {
    if (round.status === 'fulfilled') return [round.value]
    log.warn('a round failed', round.reason)
    return []
  })
  if (finished.length === 0) throw new GenerationError('Claude gave no answers just now. Start again.')
  return finished
}

// Spread over the ratings, so the titles they disliked are asked about too.
export function spreadByRating<T extends { value: number }>(cases: T[], count: number): T[] {
  const sorted = cases.toSorted((a, b) => a.value - b.value)
  if (sorted.length <= count) return sorted
  return Array.from({ length: count }, (_, n) => sorted[Math.round((n * (sorted.length - 1)) / (count - 1))])
}

export async function runComparison(input: ComparisonInput): Promise<ComparisonResult> {
  const { db, user, kind, mediaType, levers, onProgress } = input
  const settings = profileSettingsFor(user)
  await onProgress('Reading your taste profile')
  const profile = await ensureTasteProfile(db, user.id, mediaType, settings)
  // The member's limit covers what is added as well as the profile.
  let entries = settings.logLimit == null ? profile.log : profile.log.slice(0, settings.logLimit)
  if (levers.includes('people')) {
    await onProgress('Looking up who made and stars in what you logged')
    entries = await withCredits(entries, mediaType)
  }

  if (kind === 'verdict') {
    await onProgress('Asking about titles you have rated')
    return { kind, rounds: await verdictRounds(entries, toTasteSummary(profile), settings, mediaType) }
  }

  // A lever with nothing behind it stops the run, or its score would be for a
  // prompt that never had it.
  const evidence = levers.flatMap((lever) => {
    if (lever === 'effort' || lever === 'model') return []
    const found = evidenceFor(lever, entries)
    if (!found) {
      throw new GenerationError(
        `“${LEVERS[lever].label}” has nothing to add from this log. Rate more titles, or leave it out.`,
      )
    }
    return [found]
  })
  await onProgress('Choosing picks')
  const member = { label: displayLabel(user), ...toTasteSummary(profile) }
  return {
    kind,
    added: evidence.flatMap(({ shown }) => shown),
    rounds: await picksRounds({
      today: member,
      changed: Object.assign({}, member, ...evidence.map(({ prompt }) => prompt)) as MemberProfile,
      settings: picksSettingsFor(levers),
      fullLog: profile.log,
      mediaType,
    }),
  }
}

async function verdictRounds(
  entries: UserLogEntry[],
  profile: ReturnType<typeof toTasteSummary>,
  settings: TasteProfileSettings,
  mediaType: MediaType,
): Promise<VerdictRound[]> {
  const cases = entries.flatMap((entry) => {
    const { item, interaction } = entry
    const value = judgedValue(entry)
    if (!item || value == null) return []
    const source = verdictSource(mediaType, profile, entries, settings, item, { people: true })
    // With nobody in common the two prompts differ by little.
    return source.people.length > 0 ? [{ item, rating: interaction.rating, value, source }] : []
  })
  if (cases.length === 0) {
    throw new GenerationError(
      `None of the ${mediaTypeUiFor(mediaType).plural} you rated share anyone with another.`,
    )
  }

  return finishedRounds(
    spreadByRating(cases, VERDICT_ROUNDS).map(async ({ item, rating, source }): Promise<VerdictRound> => {
      const [changed, today] = await Promise.all([
        requestVerdict({
          mediaType,
          sources: [source],
          item: verdictItemFacts(item, mediaType, { people: true }),
        }),
        requestVerdict({
          mediaType,
          sources: [{ ...source, people: [] }],
          item: verdictItemFacts(item, mediaType),
        }),
      ])
      const meta = parseMediaMetadata(item.metadata)
      return {
        title: item.title,
        year: meta.releaseYear,
        posterUrl: meta.posterUrl,
        rating,
        inCommon: source.people.map(({ name }) => name),
        changed,
        today,
        changedIs: drawSide(),
      }
    }),
  )
}

async function picksRounds(input: {
  today: MemberProfile
  changed: MemberProfile
  // The changed side's. Today's is requestPicks' own.
  settings: PicksSettings
  fullLog: UserLogEntry[]
  mediaType: MediaType
}): Promise<PicksRound[]> {
  const { mediaType, fullLog } = input
  const { titles: excluded } = buildExclusions([fullLog])
  const logged = new Set(fullLog.map(({ item }) => sameWorkKey(item?.title ?? '')))

  async function picksFor(profile: MemberProfile, settings?: PicksSettings): Promise<Pick[]> {
    const { picks } = await requestPicks([profile], excluded, {}, mediaType, [mediaType], settings)
    return picks.filter((pick) => !logged.has(sameWorkKey(pick.title))).slice(0, TARGET_COUNT)
  }

  const rounds = await finishedRounds(
    Array.from({ length: PICKS_ROUNDS }, async () => {
      const [changed, today] = await Promise.all([
        picksFor(input.changed, input.settings),
        picksFor(input.today),
      ])
      return { changed, today }
    }),
  )

  // Shown bare with the catalog down, rather than lose what the model was paid for.
  const details = await lookUpPicks(
    rounds.flatMap((round) => [...round.changed, ...round.today]),
    mediaType,
  ).catch((error) => {
    log.warn('picks could not be looked up', error)
    return new Map<string, PickDetails>()
  })
  const shown = (picks: Pick[]): ComparisonPick[] =>
    picks.map((pick) => ({
      title: pick.title,
      year: pick.year,
      reason: pick.reason,
      details: details.get(pickKey(pick)) ?? null,
    }))
  return rounds.map((round) => ({
    changed: shown(round.changed),
    today: shown(round.today),
    changedIs: drawSide(),
  }))
}
