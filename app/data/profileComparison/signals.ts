// What stands out in a log: which tags, genres and people someone rates above or
// below their own average, and what they choose inside a genre. No database and no model, so it is tested directly.

import type { UserLogEntry } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'

export interface Signal {
  kind: 'tag' | 'genre' | 'creator' | 'cast'
  name: string
  // Works with a verdict, a series counting once.
  judged: number
  average: number
  score: number
}

// A dislike without a number has to land somewhere on the scale to be averaged in.
const DISLIKED_VALUE = 1.5

// Pulls a small sample towards the member's own average, so one five-star film
// doesn't outrank a director they have liked five times.
const SHRINKAGE = 3

const MIN_JUDGED = { tag: 4, genre: 4, creator: 3, cast: 3 }
const MOST_LIKED = { tag: 15, genre: 8, creator: 10, cast: 6 }
const MOST_DISLIKED = 8

// Closer to the average than this is no signal in either direction.
const MIN_SCORE = 0.1

function verdictOf({ interaction }: UserLogEntry): number | null {
  if (interaction.status === 'not_interested') return null
  return interaction.rating ?? (interaction.disliked ? DISLIKED_VALUE : null)
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function findSignals(log: UserLogEntry[], tagsById: ReadonlyMap<number, string[]>): Signal[] {
  const verdicts = log.map(verdictOf).filter((value) => value != null)
  if (verdicts.length === 0) return []
  const overall = mean(verdicts)

  const groups = new Map<string, { kind: Signal['kind']; name: string; works: Map<string, number[]> }>()

  for (const entry of log) {
    const value = verdictOf(entry)
    if (value == null || !entry.item) continue
    const meta = parseMediaMetadata(entry.item.metadata)
    // One vote per series, or a long franchise makes its whole cast favourites.
    const work = meta.series[0]?.toLowerCase() ?? `item:${entry.item.id}`

    const found: [Signal['kind'], string[]][] = [
      ['tag', tagsById.get(entry.item.id) ?? []],
      ['genre', meta.tags],
      ['creator', meta.creators.length > 0 ? meta.creators : meta.creator ? [meta.creator] : []],
      ['cast', meta.cast.map((member) => member.name)],
    ]
    for (const [kind, names] of found) {
      for (const name of new Set(names)) {
        const key = `${kind}:${name.toLowerCase()}`
        const group = groups.get(key) ?? { kind, name, works: new Map<string, number[]>() }
        group.works.set(work, [...(group.works.get(work) ?? []), value])
        groups.set(key, group)
      }
    }
  }

  return [...groups.values()]
    .map(({ kind, name, works }) => {
      const values = [...works.values()].map(mean)
      const average = mean(values)
      return {
        kind,
        name,
        judged: values.length,
        average,
        score: ((average - overall) * values.length) / (values.length + SHRINKAGE),
      }
    })
    .filter((signal) => signal.judged >= MIN_JUDGED[signal.kind])
    .toSorted((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}

export interface TagInGenre {
  tag: string
  finished: number
  rated: number
  average: number | null
}

export interface GenreBreakdown {
  genre: string
  finished: number
  average: number | null
  chosen: TagInGenre[]
  ratedHigher: TagInGenre[]
  ratedLower: TagInGenre[]
}

// Fewer finished titles than this, and a genre's parts are too thin to compare.
const MIN_IN_GENRE = 10
const MIN_TAG_IN_GENRE = 3
const MOST_GENRES = 6
const MOST_CHOSEN = 8
const MOST_RATED = { higher: 6, lower: 3 }

export interface GenreOptions {
  // What counts as a genre: a catalog's own tags also hold things like "coop".
  genres: ReadonlySet<string>
  // Counted by how often they turn up, not only by rating.
  choiceTags: ReadonlySet<string>
}

const NOT_STARTED = new Set(['want_to_consume', 'not_interested'])

// What someone goes for within each genre they spend time in: how often, since
// choosing thirty creature features says something even at an average rating,
// and how highly against that genre's own average.
export function breakDownGenres(
  log: UserLogEntry[],
  tagsById: ReadonlyMap<number, string[]>,
  { genres, choiceTags }: GenreOptions,
): GenreBreakdown[] {
  const byGenre = new Map<string, { verdict: number | null; tags: string[] }[]>()
  for (const entry of log) {
    if (!entry.item || NOT_STARTED.has(entry.interaction.status)) continue
    const tags = tagsById.get(entry.item.id) ?? []
    const names = new Set([...parseMediaMetadata(entry.item.metadata).tags, ...tags])
    for (const genre of names) {
      if (!genres.has(genre)) continue
      byGenre.set(genre, [...(byGenre.get(genre) ?? []), { verdict: verdictOf(entry), tags }])
    }
  }

  const averageOf = (titles: { verdict: number | null }[]) => {
    const verdicts = titles.map(({ verdict }) => verdict).filter((value) => value != null)
    return { rated: verdicts.length, average: verdicts.length > 0 ? mean(verdicts) : null }
  }

  return [...byGenre]
    .filter(([, titles]) => titles.length >= MIN_IN_GENRE)
    .toSorted((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, MOST_GENRES)
    .map(([genre, titles]) => {
      const { average } = averageOf(titles)
      const tags = [...new Set(titles.flatMap((title) => title.tags))]
        .filter((tag) => !genres.has(tag))
        .map((tag) => {
          const tagged = titles.filter((title) => title.tags.includes(tag))
          return { tag, finished: tagged.length, ...averageOf(tagged) }
        })
        .filter(({ finished }) => finished >= MIN_TAG_IN_GENRE)
      const scored = tags
        .filter((tag) => tag.rated >= MIN_TAG_IN_GENRE)
        .map((tag) => ({
          tag,
          score: (((tag.average ?? 0) - (average ?? 0)) * tag.rated) / (tag.rated + SHRINKAGE),
        }))
        .toSorted((a, b) => b.score - a.score || a.tag.tag.localeCompare(b.tag.tag))
      return {
        genre,
        finished: titles.length,
        average,
        chosen: tags
          .filter(({ tag }) => choiceTags.has(tag))
          .toSorted((a, b) => b.finished - a.finished || a.tag.localeCompare(b.tag))
          .slice(0, MOST_CHOSEN),
        ratedHigher: scored
          .filter(({ score }) => score >= MIN_SCORE)
          .slice(0, MOST_RATED.higher)
          .map(({ tag }) => tag),
        ratedLower: scored
          .filter(({ score }) => score <= -MIN_SCORE)
          .toReversed()
          .slice(0, MOST_RATED.lower)
          .map(({ tag }) => tag),
      }
    })
    .filter(
      ({ chosen, ratedHigher, ratedLower }) => chosen.length + ratedHigher.length + ratedLower.length > 0,
    )
}

function describeGenre({
  genre,
  finished,
  average,
  chosen,
  ratedHigher,
  ratedLower,
}: GenreBreakdown): string {
  const rated = (tags: TagInGenre[]) =>
    tags.map((tag) => `${tag.tag} (${tag.rated} rated, average ${tag.average?.toFixed(1)})`).join(', ')
  return [
    `${genre}: ${finished} finished${average == null ? '' : `, average ${average.toFixed(1)}`}`,
    chosen.length > 0 && `most often ${chosen.map((tag) => `${tag.tag} (${tag.finished})`).join(', ')}`,
    ratedHigher.length > 0 && `rated higher ${rated(ratedHigher)}`,
    ratedLower.length > 0 && `rated lower ${rated(ratedLower)}`,
  ]
    .filter(Boolean)
    .join('; ')
}

function describe({ kind, name, judged, average }: Signal): string {
  return `${kind}: ${name} (${judged} rated, average ${average.toFixed(1)})`
}

// Null when nothing stands out, so a caller can leave the block out of a prompt.
export function describeSignals(signals: Signal[], breakdowns: GenreBreakdown[] = []) {
  const kinds: Signal['kind'][] = ['tag', 'genre', 'creator', 'cast']
  const liked = kinds.flatMap((kind) =>
    signals.filter((signal) => signal.kind === kind && signal.score >= MIN_SCORE).slice(0, MOST_LIKED[kind]),
  )
  const disliked = signals
    .filter((signal) => signal.score <= -MIN_SCORE)
    .toReversed()
    .slice(0, MOST_DISLIKED)
  if (liked.length === 0 && disliked.length === 0 && breakdowns.length === 0) return null
  return {
    within_genres: breakdowns.map(describeGenre),
    above_their_average: liked.map(describe),
    below_their_average: disliked.map(describe),
  }
}
