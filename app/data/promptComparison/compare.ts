// Asks what makes better recommendations, before it is built in. Each round asks
// today's way and again with each setup's levers pulled (levers.ts).
//
// No run or allowance of the member's is touched. A taste profile that has fallen
// behind their log is rewritten, as any run would.

import { randomInt } from 'node:crypto'

import { logger } from '../../log.ts'
import type { Db } from '../db.ts'
import type { MediaType } from '../mediaItems.ts'
import { GenerationError } from '../recommendations/errors.ts'
import { buildExclusions } from '../recommendations/exclusions.ts'
import { requestPicks, SEEN_TITLES_IN_PROMPT, toTasteSummary } from '../recommendations/picks.ts'
import { TARGET_COUNT } from '../recommendations/tally.ts'
import {
  ensureTasteProfile,
  profileSettingsFor,
  type TasteProfileSettings,
} from '../recommendations/tasteProfile.ts'
import type { User } from '../schema.ts'
import { sameWorkKey } from '../titles.ts'
import { displayLabel } from '../users.ts'
import { lookUpPicks, pickKey, type PickDetails } from './details.ts'
import { changesFor, highestRatedFirst, namesMoreSeen, type Lever } from './levers.ts'

const log = logger('comparison')

const ROUNDS = 3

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

export interface ComparisonPick {
  title: string
  year: number
  reason: string
  // Null when the catalog doesn't have it.
  details: PickDetails | null
}

export interface PicksRound {
  // Today's, then each setup's in the order they were chosen.
  sides: ComparisonPick[][]
  // How many of each side's picks were left out as already seen.
  alreadySeen: number[]
  // Which of the sides is shown first, second and so on, drawn per round.
  order: number[]
}

export interface ComparisonResult {
  rounds: PicksRound[]
}

export interface ComparisonChoice {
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
  const { db, user, mediaType, setups, onProgress } = input
  await onProgress('Reading your taste profile')
  const profile = await sharedProfile(db, user.id, mediaType, profileSettingsFor(user))
  const excluded = buildExclusions([profile.log]).titles
  // Its score would be for a prompt no different from today's.
  if (setups.some(namesMoreSeen) && excluded.seen.length <= SEEN_TITLES_IN_PROMPT) {
    throw new GenerationError(
      `Today's prompt already names everything you've seen here, so “Whole log” and “Best 200” would change ` +
        `nothing. Leave them out.`,
    )
  }

  await onProgress('Choosing picks')
  const member = { label: displayLabel(user), ...toTasteSummary(profile) }
  const byRating = buildExclusions([highestRatedFirst(profile.log)]).titles
  const seen = new Set(excluded.seen.map(sameWorkKey))
  const ruledOut = new Set(excluded.rejected.map(sameWorkKey))

  async function ask(levers: Lever[]) {
    const { picks } = await requestPicks(
      [member],
      namesMoreSeen(levers) ? byRating : excluded,
      {},
      mediaType,
      [mediaType],
      changesFor(levers),
    )
    const unseen = picks.filter((pick) => !seen.has(sameWorkKey(pick.title)))
    return {
      picks: unseen.filter((pick) => !ruledOut.has(sameWorkKey(pick.title))).slice(0, TARGET_COUNT),
      alreadySeen: picks.length - unseen.length,
    }
  }

  const rounds = await finishedRounds(
    Array.from({ length: ROUNDS }, () => () => Promise.all([[], ...setups].map(ask))),
  )

  // Shown bare with the catalog down, rather than lose what the model was paid for.
  const details = await lookUpPicks(
    rounds.flat().flatMap(({ picks }) => picks),
    mediaType,
  ).catch((error) => {
    log.warn('picks could not be looked up', error)
    return new Map<string, PickDetails>()
  })
  return {
    rounds: rounds.map((sides) => ({
      sides: sides.map(({ picks }) =>
        picks.map((pick) => ({
          title: pick.title,
          year: pick.year,
          reason: pick.reason,
          details: details.get(pickKey(pick)) ?? null,
        })),
      ),
      alreadySeen: sides.map(({ alreadySeen }) => alreadySeen),
      order: drawOrder(sides.length),
    })),
  }
}
