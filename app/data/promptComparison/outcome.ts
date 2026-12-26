import type { MediaType } from '../mediaItems.ts'
import type { TasteVerdictKind } from '../tasteVerdicts/prompt.ts'
import type { ComparisonResult, VerdictRound } from './compare.ts'
import { DISLIKED_VALUE } from './standouts.ts'

export const BETTER_CHOICES = ['A', 'B', 'same'] as const

export interface ComparisonAnswers {
  // One per round.
  better: (typeof BETTER_CHOICES)[number][]
  // Picks ticked, as `round:list:index`. Empty when verdicts were compared.
  wanted: string[]
}

type Tally = { changed: number; today: number }

export function preferredOf(result: ComparisonResult, answers: ComparisonAnswers): Tally & { same: number } {
  const preferred = { changed: 0, today: 0, same: 0 }
  for (const [index, round] of result.rounds.entries()) {
    const choice = answers.better[index]
    preferred[choice === 'same' ? 'same' : choice === round.changedIs ? 'changed' : 'today']++
  }
  return preferred
}

export function wantedOf(result: ComparisonResult, answers: ComparisonAnswers): Tally {
  const wanted = { changed: 0, today: 0 }
  for (const key of answers.wanted) {
    const [index, list] = key.split(':')
    const round = result.rounds[Number(index)]
    if (round) wanted[list === round.changedIs ? 'changed' : 'today']++
  }
  return wanted
}

// Where each verdict sits on the rating scale, to measure it against a rating.
const VERDICT_VALUE: Record<TasteVerdictKind, number> = { love: 5, like: 4, mixed: 3, skip: DISLIKED_VALUE }

// How many points the verdicts were from the ratings given, on average.
export function distanceFromRatings(rounds: VerdictRound[]): Tally {
  const average = (side: 'changed' | 'today') =>
    rounds.reduce(
      (sum, round) => sum + Math.abs(VERDICT_VALUE[round[side].verdict] - (round.rating ?? DISLIKED_VALUE)),
      0,
    ) / rounds.length
  return { changed: average('changed'), today: average('today') }
}

export interface Score {
  levers: string
  kind: ComparisonResult['kind']
  mediaType: MediaType
  preferred: Tally & { same: number }
  wanted: Tally
}

// Every answered comparison added up, by what it changed. Per medium, since what
// helps one can do nothing for another. The most convincing win first.
export function scoreboard(
  answered: { levers: string; mediaType: MediaType; result: ComparisonResult; answers: ComparisonAnswers }[],
): Score[] {
  const scores = new Map<string, Score>()
  for (const { levers, mediaType, result, answers } of answered) {
    const key = [result.kind, mediaType, levers].join('|')
    const score = scores.get(key) ?? {
      levers,
      kind: result.kind,
      mediaType,
      preferred: { changed: 0, today: 0, same: 0 },
      wanted: { changed: 0, today: 0 },
    }
    const preferred = preferredOf(result, answers)
    const wanted = wantedOf(result, answers)
    score.preferred.changed += preferred.changed
    score.preferred.today += preferred.today
    score.preferred.same += preferred.same
    score.wanted.changed += wanted.changed
    score.wanted.today += wanted.today
    scores.set(key, score)
  }
  const lead = ({ preferred }: Score) => preferred.changed - preferred.today
  const wantedLead = ({ wanted }: Score) => wanted.changed - wanted.today
  return [...scores.values()].toSorted((a, b) => lead(b) - lead(a) || wantedLead(b) - wantedLead(a))
}
