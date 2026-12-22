import { sameWorkKey } from '../titles.ts'

// How many titles two lists have in common, averaged over every pair. When the
// two prompts share about as many as two runs of one prompt do, the signals are
// changing little beyond the model's own variation.
export interface SharedTitles {
  betweenPrompts: number | null
  withinToday: number | null
  withinNew: number | null
}

function average(pairs: [string[], string[]][]): number | null {
  if (pairs.length === 0) return null
  const shared = pairs.map(([a, b]) => {
    const keys = new Set(a.map(sameWorkKey))
    return b.filter((title) => keys.has(sameWorkKey(title))).length
  })
  return shared.reduce((sum, count) => sum + count, 0) / pairs.length
}

export function averageSharedTitles(today: string[][], withSignals: string[][]): SharedTitles {
  const within = (lists: string[][]) =>
    average(lists.flatMap((a, i) => lists.slice(i + 1).map((b): [string[], string[]] => [a, b])))
  return {
    betweenPrompts: average(today.flatMap((a) => withSignals.map((b): [string[], string[]] => [a, b]))),
    withinToday: within(today),
    withinNew: within(withSignals),
  }
}
