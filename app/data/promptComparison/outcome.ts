import type { MediaType } from '../mediaItems.ts'
import type { TasteVerdictKind } from '../tasteVerdicts/prompt.ts'
import type { ComparisonResult, PicksRound, VerdictRound } from './compare.ts'
import { DISLIKED_VALUE } from './standouts.ts'

// What the sides of a round are called until the reveal.
export const LETTERS = ['A', 'B', 'C', 'D'] as const
export type Letter = (typeof LETTERS)[number]

export const BETTER_CHOICES = [...LETTERS, 'same'] as const

// Given for picks only: verdicts are measured against the ratings.
export interface ComparisonAnswers {
  // The best of each round.
  better: (typeof BETTER_CHOICES)[number][]
  // Picks ticked, as `round:letter:index`.
  wanted: string[]
}

// The place in `sides` of the one shown under this letter: 0 is today's. None if
// the round has fewer sides than that.
export function sideAt(round: Pick<PicksRound, 'order'>, letter: string): number | undefined {
  return round.order[(LETTERS as readonly string[]).indexOf(letter)]
}

// Counts below are per side, in the order of a round's `sides`.
const noneOf = (rounds: { sides: unknown[] }[]): number[] => rounds[0].sides.map(() => 0)

export function preferredOf(rounds: PicksRound[], answers: ComparisonAnswers): number[] {
  const preferred = noneOf(rounds)
  for (const [index, round] of rounds.entries()) {
    const side = sideAt(round, answers.better[index])
    if (side != null) preferred[side]++
  }
  return preferred
}

export function wantedOf(rounds: PicksRound[], answers: ComparisonAnswers): number[] {
  const wanted = noneOf(rounds)
  for (const key of answers.wanted) {
    const [index, letter] = key.split(':')
    const round = rounds[Number(index)]
    const side = round && sideAt(round, letter)
    if (side != null) wanted[side]++
  }
  return wanted
}

// Where each verdict sits on the rating scale, to measure it against a rating.
export const VERDICT_VALUE: Record<TasteVerdictKind, number> = {
  love: 5,
  like: 4,
  mixed: 3,
  skip: DISLIKED_VALUE,
}

function distanceOf(round: VerdictRound, side: number): number {
  return Math.abs(VERDICT_VALUE[round.sides[side].verdict] - (round.rating ?? DISLIKED_VALUE))
}

// How many points each side's verdicts were from the ratings given, on average.
export function distanceFromRatings(rounds: VerdictRound[]): number[] {
  return rounds[0].sides.map(
    (_, side) => rounds.reduce((sum, round) => sum + distanceOf(round, side), 0) / rounds.length,
  )
}

// A setup's number beside today's.
export interface Tally {
  changed: number
  today: number
}

// How many titles this side and today's were each the nearer on.
export function nearerOf(rounds: VerdictRound[], side: number): Tally {
  const gaps = rounds.map((round) => distanceOf(round, 0) - distanceOf(round, side))
  return { changed: gaps.filter((gap) => gap > 0).length, today: gaps.filter((gap) => gap < 0).length }
}

export interface Score {
  // One setup's.
  levers: string
  kind: ComparisonResult['kind']
  mediaType: MediaType
  rounds: number
  // Rounds chosen for picks, titles nearer the rating for verdicts. The rest went
  // to another setup, or to neither.
  won: Tally
  // Null for verdicts.
  wanted: Tally | null
  // From the ratings, on average over every round. Null for picks.
  distance: Tally | null
}

export interface Scored {
  levers: string
  mediaType: MediaType
  result: ComparisonResult
  answers: ComparisonAnswers | null
}

const against = (counts: number[], side: number): Tally => ({ changed: counts[side], today: counts[0] })

function scoresIn({ levers: stored, mediaType, result, answers }: Scored): Score[] {
  const rounds = result.rounds.length
  const setups = stored.split('|').map((levers, index) => ({ levers, side: index + 1 }))
  if (result.kind === 'verdict') {
    const distance = distanceFromRatings(result.rounds)
    return setups.map(({ levers, side }) => ({
      levers,
      kind: 'verdict',
      mediaType,
      rounds,
      won: nearerOf(result.rounds, side),
      wanted: null,
      distance: against(distance, side),
    }))
  }
  if (!answers) return []
  const preferred = preferredOf(result.rounds, answers)
  const wanted = wantedOf(result.rounds, answers)
  return setups.map(({ levers, side }) => ({
    levers,
    kind: 'picks',
    mediaType,
    rounds,
    won: against(preferred, side),
    wanted: against(wanted, side),
    distance: null,
  }))
}

function combined(a: Score, b: Score): Score {
  const each = (join: (x: number, y: number) => number) => (x: Tally | null, y: Tally | null) =>
    x && y && { changed: join(x.changed, y.changed), today: join(x.today, y.today) }
  const sum = each((x, y) => x + y)
  const mean = each((x, y) => (x * a.rounds + y * b.rounds) / (a.rounds + b.rounds))
  return {
    ...a,
    rounds: a.rounds + b.rounds,
    won: sum(a.won, b.won)!,
    wanted: sum(a.wanted, b.wanted),
    distance: mean(a.distance, b.distance),
  }
}

// Every comparison with an outcome added up, by setup. Per medium, since what
// helps one can do nothing for another. The most convincing win over today's first.
export function scoreboard(comparisons: Scored[]): Score[] {
  const scores = new Map<string, Score>()
  for (const score of comparisons.flatMap(scoresIn)) {
    const key = [score.kind, score.mediaType, score.levers].join('|')
    const before = scores.get(key)
    scores.set(key, before ? combined(before, score) : score)
  }
  const lead = (tally: Tally | null) => (tally ? tally.changed - tally.today : 0)
  return [...scores.values()].toSorted((a, b) => lead(b.won) - lead(a.won) || lead(b.wanted) - lead(a.wanted))
}
