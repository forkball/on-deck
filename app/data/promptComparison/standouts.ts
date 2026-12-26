import type { UserLogEntry } from '../mediaItems.ts'
import { castOf, creatorsOf, parseMediaMetadata } from '../mediaMetadata.ts'
import { normalizeName } from '../titles.ts'

// Who and what a member rates above or below their own average.

// A dislike without a number has to land somewhere on the scale to be averaged in.
export const DISLIKED_VALUE = 1.5

// Pulls a small sample towards the member's own average, so one five-star film
// doesn't outrank a director they have liked five times.
const SHRINKAGE = 3

// Closer to the average than this says nothing in either direction.
const MIN_SCORE = 0.1

// Cast is the weaker clue: a busy supporting actor turns up everywhere.
const KINDS = {
  creator: { min: 2, most: 10, says: 'made' },
  cast: { min: 3, most: 6, says: 'in' },
  genre: { min: 4, most: 8, says: '' },
}

type Kind = keyof typeof KINDS

export interface Standouts {
  above: string[]
  below: string[]
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function judgedValue({ interaction }: UserLogEntry): number | null {
  if (interaction.status === 'not_interested') return null
  return interaction.rating ?? (interaction.disliked ? DISLIKED_VALUE : null)
}

// The judged entries that share someone with another, in one pass: matching each
// against the whole log would hold up the server on a long one.
export function withPeopleInCommon(log: UserLogEntry[]): UserLogEntry[] {
  const judged = log.flatMap((entry) => {
    if (judgedValue(entry) == null || !entry.item) return []
    const meta = parseMediaMetadata(entry.item.metadata)
    const people = new Set([...creatorsOf(meta), ...castOf(meta)].map(normalizeName))
    people.delete('')
    return [{ entry, people }]
  })
  const seen = new Map<string, number>()
  for (const name of judged.flatMap(({ people }) => [...people])) seen.set(name, (seen.get(name) ?? 0) + 1)
  return judged.flatMap(({ entry, people }) =>
    [...people].some((name) => seen.get(name)! > 1) ? [entry] : [],
  )
}

// Null when nothing of these kinds stands out.
export function findStandouts(log: UserLogEntry[], kinds: Kind[]): Standouts | null {
  const groups = new Map<string, { kind: Kind; name: string; works: Map<string, number[]> }>()
  const all: number[] = []

  for (const entry of log) {
    const value = judgedValue(entry)
    if (value == null || !entry.item) continue
    all.push(value)
    const meta = parseMediaMetadata(entry.item.metadata)
    // One vote per series, or a long franchise makes its whole cast favourites.
    const work = meta.series[0]?.toLowerCase() ?? `item:${entry.item.id}`
    const names: Record<Kind, string[]> = { creator: creatorsOf(meta), cast: castOf(meta), genre: meta.tags }
    for (const kind of kinds) {
      // By name key, so someone credited twice on one title counts once.
      for (const [nameKey, name] of new Map(names[kind].map((name) => [normalizeName(name), name]))) {
        if (nameKey === '') continue
        const key = `${kind}:${nameKey}`
        const group = groups.get(key) ?? { kind, name, works: new Map<string, number[]>() }
        group.works.set(work, [...(group.works.get(work) ?? []), value])
        groups.set(key, group)
      }
    }
  }
  if (all.length === 0) return null
  const overall = mean(all)

  const scored = [...groups.values()]
    .filter(({ kind, works }) => works.size >= KINDS[kind].min)
    .map(({ kind, name, works }) => {
      const average = mean([...works.values()].map(mean))
      return {
        kind,
        score: ((average - overall) * works.size) / (works.size + SHRINKAGE),
        line: `${name} (${`${KINDS[kind].says} ${works.size}`.trim()} rated, average ${average.toFixed(1)})`,
      }
    })
    .toSorted((a, b) => b.score - a.score || a.line.localeCompare(b.line))

  const lines = (from: typeof scored) =>
    kinds.flatMap((kind) =>
      from
        .filter((group) => group.kind === kind)
        .slice(0, KINDS[kind].most)
        .map(({ line }) => line),
    )
  const above = lines(scored.filter(({ score }) => score >= MIN_SCORE))
  const below = lines(scored.filter(({ score }) => score <= -MIN_SCORE).toReversed())
  return above.length + below.length > 0 ? { above, below } : null
}
