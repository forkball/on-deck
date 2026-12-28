import type { MediaType } from '../mediaItems.ts'
import { sameWorkKey } from '../titles.ts'
import type { ComparisonResult, PicksRound } from './compare.ts'

// What the sides of a round are called until the reveal.
export const LETTERS = ['A', 'B', 'C', 'D'] as const
export type Letter = (typeof LETTERS)[number]

export const BETTER_CHOICES = [...LETTERS, 'same'] as const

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

// How many different titles each side came up with over all the rounds.
export function differentOf(rounds: PicksRound[]): number[] {
  return rounds[0].sides.map(
    (_, side) =>
      new Set(rounds.flatMap(({ sides }) => sides[side].map(({ title }) => sameWorkKey(title)))).size,
  )
}

export function alreadySeenOf(rounds: PicksRound[]): number[] {
  return rounds[0].sides.map((_, side) => rounds.reduce((sum, { alreadySeen }) => sum + alreadySeen[side], 0))
}

// A setup's number beside today's.
export interface Tally {
  changed: number
  today: number
}

export interface Score {
  // One setup's.
  levers: string
  mediaType: MediaType
  rounds: number
  // The rest went to another setup, or to neither.
  won: Tally
  wanted: Tally
  different: Tally
  alreadySeen: Tally
}

export interface Scored {
  levers: string
  mediaType: MediaType
  result: ComparisonResult
  answers: ComparisonAnswers
}

function scoresIn({ levers: stored, mediaType, result: { rounds }, answers }: Scored): Score[] {
  const preferred = preferredOf(rounds, answers)
  const wanted = wantedOf(rounds, answers)
  const different = differentOf(rounds)
  const alreadySeen = alreadySeenOf(rounds)
  return stored.split('|').map((levers, index) => {
    const against = (counts: number[]): Tally => ({ changed: counts[index + 1], today: counts[0] })
    return {
      levers,
      mediaType,
      rounds: rounds.length,
      won: against(preferred),
      wanted: against(wanted),
      different: against(different),
      alreadySeen: against(alreadySeen),
    }
  })
}

const sum = (a: Tally, b: Tally): Tally => ({ changed: a.changed + b.changed, today: a.today + b.today })

function combined(a: Score, b: Score): Score {
  return {
    ...a,
    rounds: a.rounds + b.rounds,
    won: sum(a.won, b.won),
    wanted: sum(a.wanted, b.wanted),
    different: sum(a.different, b.different),
    alreadySeen: sum(a.alreadySeen, b.alreadySeen),
  }
}

// Every answered comparison added up, by setup. Per medium, since what helps one can
// do nothing for another. The most convincing win over today's first.
export function scoreboard(comparisons: Scored[]): Score[] {
  const scores = new Map<string, Score>()
  for (const score of comparisons.flatMap(scoresIn)) {
    const key = `${score.mediaType}|${score.levers}`
    const before = scores.get(key)
    scores.set(key, before ? combined(before, score) : score)
  }
  const lead = (tally: Tally) => tally.changed - tally.today
  return [...scores.values()].toSorted((a, b) => lead(b.won) - lead(a.won) || lead(b.wanted) - lead(a.wanted))
}
