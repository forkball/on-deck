import type { UserLogEntry } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'
import { findStandouts, judgedValue } from './standouts.ts'

export type ComparisonKind = 'verdict' | 'picks'

// What a comparison can add to today's prompts. Adding one is an entry here, and
// a case in evidenceFor and a line in NOTES if it puts something in the prompt.
export const LEVERS = {
  people: {
    label: 'People',
    hint: 'Directors, actors, authors and studios. A list gets those you rate above or below your average; “Would you like it?” gets those the title shares with others you rated.',
  },
  titles: {
    label: 'Favourite titles',
    hint: 'Your highest and lowest rated titles by name, up to 45. Today a list gets none and “Would you like it?” up to 30.',
  },
  genres: { label: 'Genres', hint: 'Genres you rate above or below your average, with how often.' },
  recent: { label: 'Recent taste', hint: 'What you rated most recently, to lean towards your current mood.' },
  effort: { label: 'More thinking', hint: 'The same prompt, with Claude given longer to think. Slower.' },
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
    .map((lever) => LEVERS[lever].label)
    .join(' + ')
}

// What one lever adds: fields for the member's profile in the prompt, and the
// same shown on the page once the comparison is answered.
export interface Evidence {
  prompt: Record<string, string | string[]>
  shown: { heading: string; lines: string[] }[]
}

const NOTES: Record<ComparisonKind, Record<Exclude<Lever, 'effort'>, string>> = {
  picks: {
    people:
      'A clue to what they respond to. Something else by one of these people is welcome where it ' +
      'fits, but do not fill the list with them.',
    genres:
      'A low genre is one to be choosy in, not to avoid: they keep trying it. Suggest what is ' +
      'exceptional there.',
    titles:
      'Ratings run 0.5 to 5. Look for what the highest share that the lowest lack, beyond genre. ' +
      'They have finished all of these, so suggest none of them.',
    recent:
      'Newest first, ratings 0.5 to 5. Lean towards where their taste is now, without dropping the ' +
      'rest of the profile. They have finished all of these, so suggest none of them.',
  },
  verdict: {
    people: 'A clue to what they respond to, where one of these people is behind the title below.',
    genres:
      'A low genre counts against the title below only a little: they keep trying it, and the ' +
      'exceptional ones can still land.',
    titles:
      'Ratings run 0.5 to 5. Look for what the highest share that the lowest lack, beyond genre, and ' +
      'which of the two the title below is closer to.',
    recent:
      'Newest first, ratings 0.5 to 5. Give where their taste is now a little more weight, without ' +
      'dropping the rest of the profile.',
  },
}

const HIGHEST = 30
const LOWEST = 15
const RECENT = 15

const LIKED_FROM = 4
const DISLIKED_TO = 2

function titleLine({ item }: UserLogEntry, value: number): string {
  const year = parseMediaMetadata(item!.metadata).releaseYear
  return `${item!.title}${year == null ? '' : ` (${year})`}: ${value}`
}

// Null when the log has nothing to give this lever.
export function evidenceFor(
  lever: Exclude<Lever, 'effort'>,
  log: UserLogEntry[],
  kind: ComparisonKind,
): Evidence | null {
  const note = NOTES[kind][lever]
  const judged = log.flatMap((entry) => {
    const value = judgedValue(entry)
    return value == null || !entry.item ? [] : [{ value, line: titleLine(entry, value) }]
  })

  switch (lever) {
    case 'people': {
      const people = findStandouts(log, ['creator', 'cast'])
      return (
        people && {
          prompt: {
            people_rated_above_their_average: people.above,
            people_rated_below_their_average: people.below,
            people_note: note,
          },
          shown: [
            { heading: 'People above your average', lines: people.above },
            { heading: 'People below your average', lines: people.below },
          ],
        }
      )
    }
    case 'genres': {
      const genres = findStandouts(log, ['genre'])
      return (
        genres && {
          prompt: {
            genres_rated_above_their_average: genres.above,
            genres_rated_below_their_average: genres.below,
            genres_note: note,
          },
          shown: [
            { heading: 'Genres above your average', lines: genres.above },
            { heading: 'Genres below your average', lines: genres.below },
          ],
        }
      )
    }
    case 'titles': {
      // The log arrives most recent first, so ties go to the recent ones.
      const highest = judged
        .filter(({ value }) => value >= LIKED_FROM)
        .toSorted((a, b) => b.value - a.value)
        .slice(0, HIGHEST)
        .map(({ line }) => line)
      const lowest = judged
        .filter(({ value }) => value <= DISLIKED_TO)
        .toSorted((a, b) => a.value - b.value)
        .slice(0, LOWEST)
        .map(({ line }) => line)
      if (highest.length + lowest.length === 0) return null
      return {
        prompt: {
          titles_rated_highest: highest,
          titles_rated_lowest: lowest,
          titles_note: note,
        },
        shown: [
          { heading: 'Highest rated', lines: highest },
          { heading: 'Lowest rated', lines: lowest },
        ],
      }
    }
    case 'recent': {
      const recent = judged.slice(0, RECENT).map(({ line }) => line)
      if (recent.length === 0) return null
      return {
        prompt: {
          rated_most_recently: recent,
          recent_note: note,
        },
        shown: [{ heading: 'Rated most recently', lines: recent }],
      }
    }
  }
}
