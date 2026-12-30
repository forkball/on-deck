import type { TasteVerdictKind } from '../tasteVerdicts/prompt.ts'

// Turning each person's score for each title into one order for everyone.
// Database-free, so the rule is tested directly.

export const MIN_LIST_ITEMS = 2
export const MAX_LIST_ITEMS = 10

export interface ScoredItem {
  // By user id, 0 to 100.
  memberScores: Record<string, number>
}

// Halfway between the group's average and its least keen member. The average
// alone puts a title two people love and one can't stand above one all three
// would enjoy, and the lowest alone ignores everyone but the hardest to please.
export function groupScore(scores: number[]): number {
  if (scores.length === 0) return 0
  const average = scores.reduce((sum, score) => sum + score, 0) / scores.length
  return Math.round((average + Math.min(...scores)) / 2)
}

// Best first. A tie keeps the order the list was given in.
export function orderForGroup<T extends ScoredItem>(items: T[]): (T & { score: number })[] {
  return items
    .map((item) => ({ ...item, score: groupScore(Object.values(item.memberScores)) }))
    .sort((a, b) => b.score - a.score)
}

// The bands the model is told to score by, in the taste verdicts' own terms.
export function verdictForScore(score: number): TasteVerdictKind {
  if (score >= 80) return 'love'
  if (score >= 60) return 'like'
  if (score >= 40) return 'mixed'
  return 'skip'
}

// Which of a person's tastes to judge a list by: those for the media on it, or
// all they have when they've logged none of those. Someone with only films
// logged can still be asked about a book.
export function tastesToRead<T>(listTypes: readonly T[], logged: ReadonlySet<T>): T[] {
  const onList = [...new Set(listTypes)].filter((type) => logged.has(type))
  return onList.length > 0 ? onList : [...logged]
}
