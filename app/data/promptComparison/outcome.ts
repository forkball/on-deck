import type { MediaType } from '../mediaItems.ts'
import type { TasteVerdictKind } from '../tasteVerdicts/prompt.ts'
import type { ComparisonResult, Round, VerdictRound } from './compare.ts'
import { DISLIKED_VALUE } from './standouts.ts'

// What the sides of a round are called until the reveal.
export const LETTERS = ['A', 'B', 'C', 'D'] as const
export type Letter = (typeof LETTERS)[number]

export const BETTER_CHOICES = [...LETTERS, 'same'] as const

export interface ComparisonAnswers {
  // The best of each round.
  better: (typeof BETTER_CHOICES)[number][]
  // Picks ticked, as `round:letter:index`. Empty when verdicts were compared.
  wanted: string[]
}

// The place in `sides` of the one shown under this letter: 0 is today's. None if
// the round has fewer sides than that.
export function sideAt(round: Pick<Round<unknown>, 'order'>, letter: string): number | undefined {
  return round.order[(LETTERS as readonly string[]).indexOf(letter)]
}

// Counts below are per side, in the order of a round's `sides`.
const noneOf = (result: ComparisonResult): number[] => result.rounds[0].sides.map(() => 0)

export function preferredOf(
  result: ComparisonResult,
  answers: ComparisonAnswers,
): { sides: number[]; same: number } {
  const preferred = { sides: noneOf(result), same: 0 }
  for (const [index, round] of result.rounds.entries()) {
    const side = sideAt(round, answers.better[index])
    if (side == null) preferred.same++
    else preferred.sides[side]++
  }
  return preferred
}

export function wantedOf(result: ComparisonResult, answers: ComparisonAnswers): number[] {
  const wanted = noneOf(result)
  for (const key of answers.wanted) {
    const [index, letter] = key.split(':')
    const round = result.rounds[Number(index)]
    const side = round && sideAt(round, letter)
    if (side != null) wanted[side]++
  }
  return wanted
}

// Where each verdict sits on the rating scale, to measure it against a rating.
const VERDICT_VALUE: Record<TasteVerdictKind, number> = { love: 5, like: 4, mixed: 3, skip: DISLIKED_VALUE }

// How many points each side's verdicts were from the ratings given, on average.
export function distanceFromRatings(rounds: VerdictRound[]): number[] {
  return rounds[0].sides.map(
    (_, side) =>
      rounds.reduce(
        (sum, round) =>
          sum + Math.abs(VERDICT_VALUE[round.sides[side].verdict] - (round.rating ?? DISLIKED_VALUE)),
        0,
      ) / rounds.length,
  )
}

type Tally = { changed: number; today: number }

export interface Score {
  // One setup's.
  levers: string
  kind: ComparisonResult['kind']
  mediaType: MediaType
  rounds: number
  // `other` went to another setup in the same comparison.
  preferred: Tally & { other: number; same: number }
  wanted: Tally
  // From the ratings, on average over every round. Null for picks.
  distance: Tally | null
}

// Every answered comparison added up, by setup. Per medium, since what helps one
// can do nothing for another. The most convincing win over today's first.
export function scoreboard(
  answered: { levers: string; mediaType: MediaType; result: ComparisonResult; answers: ComparisonAnswers }[],
): Score[] {
  const scores = new Map<string, Score>()
  for (const { levers: stored, mediaType, result, answers } of answered) {
    const preferred = preferredOf(result, answers)
    const wanted = wantedOf(result, answers)
    const distance = result.kind === 'verdict' ? distanceFromRatings(result.rounds) : null
    const rounds = result.rounds.length
    for (const [index, levers] of stored.split('|').entries()) {
      const side = index + 1
      const key = [result.kind, mediaType, levers].join('|')
      const score = scores.get(key) ?? {
        levers,
        kind: result.kind,
        mediaType,
        rounds: 0,
        preferred: { changed: 0, today: 0, other: 0, same: 0 },
        wanted: { changed: 0, today: 0 },
        distance: distance && { changed: 0, today: 0 },
      }
      score.preferred.changed += preferred.sides[side]
      score.preferred.today += preferred.sides[0]
      score.preferred.same += preferred.same
      score.preferred.other += rounds - preferred.sides[side] - preferred.sides[0] - preferred.same
      score.wanted.changed += wanted[side]
      score.wanted.today += wanted[0]
      if (score.distance && distance) {
        const over = (before: number, next: number) =>
          (before * score.rounds + next * rounds) / (score.rounds + rounds)
        score.distance = {
          changed: over(score.distance.changed, distance[side]),
          today: over(score.distance.today, distance[0]),
        }
      }
      score.rounds += rounds
      scores.set(key, score)
    }
  }
  const lead = ({ preferred }: Score) => preferred.changed - preferred.today
  const wantedLead = ({ wanted }: Score) => wanted.changed - wanted.today
  return [...scores.values()].toSorted((a, b) => lead(b) - lead(a) || wantedLead(b) - wantedLead(a))
}
