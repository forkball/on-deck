// What stands out in a log: which tags, genres and people someone rates above or
// below their own average. No database and no model, so it is tested directly.

import type { UserLogEntry } from '../../app/data/mediaItems.ts'
import { parseMediaMetadata } from '../../app/data/mediaMetadata.ts'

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

function describe({ kind, name, judged, average }: Signal): string {
  return `${kind}: ${name} (${judged} rated, average ${average.toFixed(1)})`
}

// Null when nothing stands out, so a caller can leave the block out of a prompt.
export function describeSignals(signals: Signal[]) {
  const kinds: Signal['kind'][] = ['tag', 'genre', 'creator', 'cast']
  const liked = kinds.flatMap((kind) =>
    signals.filter((signal) => signal.kind === kind && signal.score >= MIN_SCORE).slice(0, MOST_LIKED[kind]),
  )
  const disliked = signals
    .filter((signal) => signal.score <= -MIN_SCORE)
    .toReversed()
    .slice(0, MOST_DISLIKED)
  if (liked.length === 0 && disliked.length === 0) return null
  return { above_their_average: liked.map(describe), below_their_average: disliked.map(describe) }
}
