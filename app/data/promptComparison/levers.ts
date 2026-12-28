import type { UserLogEntry } from '../mediaItems.ts'
import { SEEN_TITLES_IN_PROMPT, type PicksChanges } from '../recommendations/picks.ts'

// What a comparison can change about today's prompt. Adding one is an entry here
// and a line in changesFor.
export const LEVERS = {
  whole: 'Whole log',
  best: `Best ${SEEN_TITLES_IN_PROMPT}`,
  variety: 'More variety',
} as const

export type Lever = keyof typeof LEVERS

export const LEVER_KEYS = Object.keys(LEVERS) as Lever[]

// In the order above, each once, so the same choice is always stored the same way.
export function serializeLevers(levers: readonly string[]): string {
  return LEVER_KEYS.filter((lever) => levers.includes(lever)).join(',')
}

export function parseLevers(value: string): Lever[] {
  const stored = value.split(',')
  return LEVER_KEYS.filter((lever) => stored.includes(lever))
}

// How many setups one comparison can hold beside today's. More would be more to
// read in one sitting than anyone judges fairly.
export const MAX_SETUPS = 3

// Each setup's levers, the way a comparison's row holds them. An empty one is
// today's, which is always there, and a repeat would split its own votes.
export function serializeSetups(setups: readonly (readonly string[])[]): string {
  return [...new Set(setups.map(serializeLevers))].filter((levers) => levers !== '').join('|')
}

export function parseSetups(value: string): Lever[][] {
  return value.split('|').map(parseLevers)
}

export function leverLabels(value: string): string {
  return parseLevers(value)
    .map((lever) => LEVERS[lever])
    .join(' + ')
}

// What every seen title in the prompt stops at, so a long log can't grow it without end.
const WHOLE_LOG_LIMIT = 1500

export function changesFor(levers: readonly Lever[]): PicksChanges {
  return {
    ...(levers.includes('best') && { highestRatedSeen: SEEN_TITLES_IN_PROMPT }),
    ...(levers.includes('whole') && { highestRatedSeen: WHOLE_LOG_LIMIT }),
    ...(levers.includes('variety') && { variety: true }),
  }
}

export function namesMoreSeen(levers: readonly Lever[]): boolean {
  return changesFor(levers).highestRatedSeen != null
}

// The whole log names the best of it too, so a setup with both is only the whole log.
export function contradicts(levers: readonly Lever[]): boolean {
  return levers.includes('whole') && levers.includes('best')
}

// Picks that repeat something seen mostly repeat something liked. The log arrives
// most recent first, so ties go to the recent ones, and the unrated go last.
export function highestRatedFirst(log: UserLogEntry[]): UserLogEntry[] {
  return log.toSorted((a, b) => (b.interaction.rating ?? 0) - (a.interaction.rating ?? 0))
}
