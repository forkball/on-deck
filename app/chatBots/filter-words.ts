import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, type ActiveMediaType } from '../mediaTypes.ts'
import { chatRunRequest, filterOptions, type FilterOption, type FilterValues } from './filters.ts'
import type { ChatRunRequest } from './recommend.ts'

// Telegram's commands take plain text, so filters are read out of words typed in
// any order: "/recommend horror movies before 1990s short".

// "Sci-Fi & Fantasy" and "sci fi fantasy" both come out as the same words.
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

const SYNONYMS: Record<string, string[]> = {
  'science fiction': ['sci fi', 'scifi'],
  'sci-fi & fantasy': ['scifi'],
  coop: ['co op'],
}

interface Phrase {
  words: string[]
  option: FilterOption['name']
  value: string
}

// The ways each choice can be typed. A choice that names several things answers
// to each of them: "action" is TV's "action & adventure", "rpg" is
// "role-playing (rpg)".
function phrasesFor(mediaType: ActiveMediaType): Phrase[] {
  const whole: Phrase[] = []
  const parts: Phrase[] = []
  for (const { name, choices } of filterOptions(mediaType)) {
    if (name === 'taste') continue
    for (const { label, value } of choices) {
      const add = (list: Phrase[], text: string) => list.push({ words: wordsOf(text), option: name, value })
      for (const text of [value, ...(SYNONYMS[value] ?? [])]) add(whole, text)
      if (name === 'decade') {
        add(whole, label)
        // "90s" is only ever the last century; "10s" is only ever this one.
        add(whole, label.slice(2))
      }
      if (name === 'genre') for (const part of value.split(/[&/()]/)) add(parts, part)
    }
  }
  // Longest first, so "science fiction" isn't read as "science"; and a full name
  // ahead of a part of another.
  const byLength = (a: Phrase, b: Phrase) => b.words.length - a.words.length
  return [...whole.sort(byLength), ...parts.filter(({ words }) => words.length > 0).sort(byLength)]
}

function mediaTypeOf(word: string): ActiveMediaType | undefined {
  return ACTIVE_MEDIA_TYPES.find((type) => word === type || word === MEDIA_TYPE_UI[type].slug)
}

const FILLER = new Set(['and', 'from', 'the', 'on', 'in', 'a'])

export type ParsedRequest =
  | { kind: 'request'; request: ChatRunRequest }
  | { kind: 'no_type' }
  | { kind: 'refused'; mediaType: ActiveMediaType; message: string }

export function parseRecommendWords(text: string): ParsedRequest {
  const words = wordsOf(text)
  const typeAt = words.findIndex((word) => mediaTypeOf(word))
  if (typeAt === -1) return { kind: 'no_type' }
  const mediaType = mediaTypeOf(words[typeAt])!
  words.splice(typeAt, 1)

  const given: FilterValues = {}
  const phrases = phrasesFor(mediaType)
  let force = false

  for (let i = 0; i < words.length;) {
    if (words[i] === 'new') {
      force = true
      i++
      continue
    }

    if (words[i] === 'based' && words[i + 1] === 'on') {
      const tastes = new Set<ActiveMediaType>()
      for (i += 2; i < words.length; i++) {
        const taste = mediaTypeOf(words[i])
        if (taste) tastes.add(taste)
        else if (words[i] !== 'and') break
      }
      given.taste = ACTIVE_MEDIA_TYPES.filter((type) => tastes.has(type)).join(',')
      continue
    }

    const found = phrases.find((phrase) => phrase.words.every((word, offset) => words[i + offset] === word))
    if (found) {
      if (given[found.option] != null && given[found.option] !== found.value) {
        const name = found.option.replaceAll('_', ' ')
        return { kind: 'refused', mediaType, message: `Pick one ${name} at a time.` }
      }
      given[found.option] = found.value
      i += found.words.length
      continue
    }

    if (!FILLER.has(words[i])) {
      return { kind: 'refused', mediaType, message: `I don't know the filter "${words[i]}".` }
    }
    i++
  }

  return { kind: 'request', request: chatRunRequest(mediaType, given, force) }
}

// Every filter a medium takes, in words parseRecommendWords reads.
export function describeFilterWords(mediaType: ActiveMediaType): string {
  const lines = filterOptions(mediaType).flatMap(({ name, choices }): string[] => {
    if (name === 'taste' || name === 'relative_to_decade') return []
    const title = name.replaceAll('_', ' ')
    if (name === 'length') {
      return [
        `${title}: ${choices.map(({ label, value }) => `${wordsOf(value).join(' ')} (${label})`).join(', ')}`,
      ]
    }
    if (name === 'decade') return [`${title}: 1990s, before 1990s, after 1990s`]
    return [`${title}: ${choices.map(({ value }) => value).join(', ')}`]
  })
  const other = ACTIVE_MEDIA_TYPES.find((type) => type !== mediaType)!
  return [...lines, `taste: based on ${MEDIA_TYPE_UI[mediaType].slug} and ${MEDIA_TYPE_UI[other].slug}`].join(
    '\n',
  )
}
