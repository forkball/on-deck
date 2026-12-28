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
import { requestPicks, toTasteSummary, type MemberProfile, type Pick } from '../recommendations/picks.ts'
import { TARGET_COUNT } from '../recommendations/tally.ts'
import {
  ensureTasteProfile,
  profileSettingsFor,
  type TasteProfileSettings,
} from '../recommendations/tasteProfile.ts'
import type { User } from '../schema.ts'
import {
  sharedPeople,
  verdictItemFacts,
  verdictSource,
  type TasteVerdictKind,
} from '../tasteVerdicts/prompt.ts'
import { requestVerdict } from '../tasteVerdicts/verdicts.ts'
import { namesTitle, sameWorkKey } from '../titles.ts'
import { displayLabel } from '../users.ts'
import { withCredits } from './credits.ts'
import { lookUpPicks, pickKey, type PickDetails } from './details.ts'
import { evidenceFor, LEVER_KEYS, LEVERS, type ComparisonKind, type Evidence, type Lever } from './levers.ts'
import { judgedValue, withPeopleInCommon } from './standouts.ts'

const log = logger('comparison')

const VERDICT_ROUNDS = 24
const PICKS_ROUNDS = 3

// How many rounds ask at once, over every comparison running here, since they
// share the members' rate limit.
const ROUNDS_AT_ONCE = 6
let asking = 0
const waiting: (() => void)[] = []

async function inTurn<T>(round: () => Promise<T>): Promise<T> {
  if (asking < ROUNDS_AT_ONCE) asking++
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    return await round()
  } finally {
    // A waiting round takes this one's place, so the count stays as it is.
    const next = waiting.shift()
    if (next) next()
    else asking--
  }
}

interface Round<Side> {
  // Today's, then each setup's in the order they were chosen.
  sides: Side[]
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
  // Empty unless people were added.
  inCommon: string[]
}

export interface ComparisonPick {
  title: string
  year: number
  reason: string
  // Null when the catalog doesn't have it.
  details: PickDetails | null
}

export interface PicksRound extends Round<ComparisonPick[]> {
  // Which of the sides is shown first, second and so on, drawn per round.
  order: number[]
}

export type ComparisonResult =
  // `added` is everything any setup added.
  | { kind: 'verdict'; added: Evidence['shown']; rounds: VerdictRound[] }
  | { kind: 'picks'; added: Evidence['shown']; rounds: PicksRound[] }

export interface ComparisonChoice {
  kind: ComparisonKind
  mediaType: MediaType
  setups: Lever[][]
}

interface ComparisonInput extends ComparisonChoice {
  db: Db
  user: User
  onProgress: (progress: string) => Promise<void>
}

function drawOrder(count: number): number[] {
  const order = Array.from({ length: count }, (_, index) => index)
  for (let last = count - 1; last > 0; last--) {
    const other = randomInt(last + 1)
    ;[order[last], order[other]] = [order[other], order[last]]
  }
  return order
}

// One failed call costs its own round, not the calls the others have paid for.
async function finishedRounds<T>(rounds: (() => Promise<T>)[]): Promise<T[]> {
  const settled = await Promise.allSettled(rounds.map(inTurn))
  const finished = settled.flatMap((round) => {
    if (round.status === 'fulfilled') return [round.value]
    log.warn('a round failed', round.reason)
    return []
  })
  if (finished.length === 0) throw new GenerationError('Claude gave no answers just now. Start again.')
  return finished
}

// One at random from each step up the ratings: the titles they disliked are asked
// about too, and another run asks about others.
export function spreadByRating<T extends { value: number }>(cases: T[], count: number): T[] {
  const sorted = cases.toSorted((a, b) => a.value - b.value)
  if (sorted.length <= count) return sorted
  const edge = (step: number) => Math.floor((step * sorted.length) / count)
  return Array.from({ length: count }, (_, step) => sorted[randomInt(edge(step), edge(step + 1))])
}

// A lever with nothing behind it stops the run, or its score would be for a
// prompt that never had it.
function addedBy(levers: Lever[], log: UserLogEntry[], kind: ComparisonKind): Evidence {
  const evidence = levers.flatMap((lever) => {
    if (lever === 'effort') return []
    // A verdict names the people its title shares instead: see sharedPeople.
    if (lever === 'people' && kind === 'verdict') return []
    const found = evidenceFor(lever, log, kind)
    if (!found) {
      throw new GenerationError(
        `“${LEVERS[lever]}” has nothing to add from this log. Rate more titles, or leave it out.`,
      )
    }
    return [found]
  })
  return {
    prompt: Object.assign({}, ...evidence.map(({ prompt }) => prompt)),
    shown: evidence.flatMap(({ shown }) => shown),
  }
}

// Comparisons started together wait on one profile, so it is paid for once and
// they are all judged on the same one.
const readingProfiles = new Map<string, ReturnType<typeof ensureTasteProfile>>()

function sharedProfile(
  db: Db,
  userId: number,
  mediaType: MediaType,
  settings: TasteProfileSettings,
): ReturnType<typeof ensureTasteProfile> {
  const key = `${userId}:${mediaType}`
  const reading =
    readingProfiles.get(key) ??
    ensureTasteProfile(db, userId, mediaType, settings).finally(() => readingProfiles.delete(key))
  readingProfiles.set(key, reading)
  return reading
}

export async function runComparison(input: ComparisonInput): Promise<ComparisonResult> {
  const { db, user, kind, mediaType, setups, onProgress } = input
  const levers = LEVER_KEYS.filter((lever) => setups.some((setup) => setup.includes(lever)))
  const settings = profileSettingsFor(user)
  await onProgress('Reading your taste profile')
  const profile = await sharedProfile(db, user.id, mediaType, settings)
  // The member's limit covers what is added as well as the profile.
  let entries = settings.logLimit == null ? profile.log : profile.log.slice(0, settings.logLimit)
  if (levers.includes('people')) {
    await onProgress('Looking up who made and stars in what you logged')
    entries = await withCredits(entries, mediaType)
  }

  const added = addedBy(levers, entries, kind).shown
  if (kind === 'verdict') {
    await onProgress('Asking about titles you have rated')
    const rounds = await verdictRounds({
      entries,
      profile: toTasteSummary(profile),
      settings,
      mediaType,
      setups,
    })
    return { kind, added, rounds }
  }

  await onProgress('Choosing picks')
  const member = { label: displayLabel(user), ...toTasteSummary(profile) }
  return {
    kind,
    added,
    rounds: await picksRounds({
      sides: [
        { profile: member },
        ...setups.map((setup) => ({
          profile: { ...member, ...addedBy(setup, entries, kind).prompt },
          effort: setup.includes('effort') ? ('high' as const) : undefined,
        })),
      ],
      fullLog: profile.log,
      mediaType,
    }),
  }
}

async function verdictRounds(input: {
  entries: UserLogEntry[]
  profile: ReturnType<typeof toTasteSummary>
  settings: TasteProfileSettings
  mediaType: MediaType
  setups: Lever[][]
}): Promise<VerdictRound[]> {
  const { entries, profile, settings, mediaType, setups } = input
  const people = setups.some((setup) => setup.includes('people'))
  // With nobody in common, adding people would change little.
  const cases = (people ? withPeopleInCommon(entries) : entries).flatMap((entry) => {
    const value = judgedValue(entry)
    if (!entry.item || value == null) return []
    // The summary is in every prompt, and one that names the title answers for it.
    if (namesTitle(profile.summary, entry.item.title)) return []
    return [{ item: entry.item, rating: entry.interaction.rating, value }]
  })
  if (cases.length === 0) {
    const { plural } = mediaTypeUiFor(mediaType)
    throw new GenerationError(
      people
        ? `None of the ${plural} you rated can be asked about: they share nobody with another.`
        : `You haven't rated any ${plural} that can be asked about yet.`,
    )
  }

  return finishedRounds(
    spreadByRating(cases, VERDICT_ROUNDS).map(({ item, rating }) => async (): Promise<VerdictRound> => {
      // Without the title itself, or their rating of it would answer the question.
      const others = entries.filter((entry) => entry.item?.id !== item.id)
      const ask = (levers: Lever[]) => {
        const options = { people: levers.includes('people') }
        const source = verdictSource(mediaType, profile, entries, settings, item, options)
        const { prompt } = addedBy(levers, others, 'verdict')
        return requestVerdict(
          {
            mediaType,
            sources: [Object.keys(prompt).length > 0 ? { ...source, evidence: prompt } : source],
            item: verdictItemFacts(item, mediaType, options),
          },
          levers.includes('effort') ? 'high' : undefined,
        )
      }
      const sides = await Promise.all([[], ...setups].map(ask))
      const meta = parseMediaMetadata(item.metadata)
      return {
        title: item.title,
        year: meta.releaseYear,
        posterUrl: meta.posterUrl,
        rating,
        inCommon: people ? sharedPeople(entries, settings, item).map(({ name }) => name) : [],
        sides,
      }
    }),
  )
}

async function picksRounds(input: {
  // No effort is requestPicks' own.
  sides: { profile: MemberProfile; effort?: 'high' }[]
  fullLog: UserLogEntry[]
  mediaType: MediaType
}): Promise<PicksRound[]> {
  const { mediaType, fullLog } = input
  const { titles: excluded } = buildExclusions([fullLog])
  const logged = new Set(fullLog.map(({ item }) => sameWorkKey(item?.title ?? '')))

  async function picksFor({ profile, effort }: (typeof input.sides)[number]): Promise<Pick[]> {
    const { picks } = await requestPicks([profile], excluded, {}, mediaType, [mediaType], effort)
    return picks.filter((pick) => !logged.has(sameWorkKey(pick.title))).slice(0, TARGET_COUNT)
  }

  const rounds = await finishedRounds(
    Array.from({ length: PICKS_ROUNDS }, () => () => Promise.all(input.sides.map(picksFor))),
  )

  // Shown bare with the catalog down, rather than lose what the model was paid for.
  const details = await lookUpPicks(rounds.flat(2), mediaType).catch((error) => {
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
  return rounds.map((sides) => ({ sides: sides.map(shown), order: drawOrder(sides.length) }))
}
