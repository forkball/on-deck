// How well a book answers what was searched for, decided on our side of the
// catalog.
//
// Open Library matches any word against anything it holds on a book, so "project
// hail mary" comes back with Othello behind it. Nothing in the answer marks where
// the real matches stop; this works it out from the title, the credits and the
// series, and drops what answers none of the words.
//
// Google Books' results are only ever judged here as a list, never reordered or
// thinned: its branding guidelines forbid both, and mixing them with another
// catalog's (https://developers.google.com/books/branding).
//
// Database-free, like editions.ts, so the rules are tested directly.

import { mainTitle, normalizeName, normalizeTitle } from '../titles.ts'

export interface BookFacts {
  // Every title the book goes by, as written: its own, and any edition's.
  titles: string[]
  // Every credited name, spelled every way the catalog holds.
  creators: string[]
  series?: string[]
  readers: number
}

// Lower is better.
const EXACT = 0
const NEAR = 1
const CONTAINS = 2
// Answers only some of the words.
const WEAK = 3

// Words a person leaves out or adds without meaning another book.
const SMALL_WORDS = new Set(['a', 'an', 'and', 'by', 'of', 'the'])

function wordsOf(text: string): string[] {
  return normalizeTitle(text).split(' ').filter(Boolean)
}

// One letter wrong, missing or extra: "forth" for "fourth", "karamozov" for
// "karamazov". Short words are left out, since one letter makes "wing" "king".
const TYPO_MIN_LENGTH = 5

function isTypoOf(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < TYPO_MIN_LENGTH || Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  const room = Math.min(a.length, b.length) - start
  while (end < room && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return Math.max(a.length, b.length) - start - end <= 1
}

// The last word may be half typed, since the suggestions search on every pause.
function looselyIn(word: string, others: string[], halfTyped: boolean): boolean {
  return others.some(
    (other) => other === word || (halfTyped && other.startsWith(word)) || isTypoOf(word, other),
  )
}

function tierFor(query: string[], facts: BookFacts): number {
  const isLast = (index: number) => index === query.length - 1
  // Which of the words are in each credited name. "jk" is in "J. K. Rowling", the
  // initials run together.
  const perName = facts.creators.map((name) => {
    const parts = wordsOf(name)
    const joined = normalizeName(name)
    return query.map(
      (word, index) => looselyIn(word, parts, isLast(index)) || (word.length > 1 && joined.startsWith(word)),
    )
  })
  const named = query.map((_, index) => perName.some((words) => words[index]))

  let best = WEAK
  const titles = new Set(facts.titles.flatMap((title) => [title, mainTitle(title)]))
  for (const title of titles) {
    const words = wordsOf(title)
    if (words.length === 0) continue

    const wholeTitle = words.every((word) => query.includes(word))
    if (wholeTitle && query.every((word, index) => words.includes(word) || named[index])) return EXACT

    const queryInTitle = query.every(
      (word, index) => SMALL_WORDS.has(word) || named[index] || looselyIn(word, words, isLast(index)),
    )
    if (!queryInTitle) continue
    const titleInQuery = words.every(
      (word) =>
        SMALL_WORDS.has(word) || query.some((asked, index) => looselyIn(asked, [word], isLast(index))),
    )
    best = Math.min(best, titleInQuery ? NEAR : CONTAINS)
  }

  // A full name is a search for that person's books. One word is not: "James" is
  // the novel before it is everyone called James. Nor are words spread over several
  // people: "James Percival Everett" is not what Everett and James Kincaid wrote.
  if (named.every(Boolean)) {
    const fullName =
      query.filter((word) => !SMALL_WORDS.has(word)).length > 1 &&
      perName.some((words) => words.every(Boolean))
    return fullName ? EXACT : Math.min(best, CONTAINS)
  }

  const series = (facts.series ?? []).flatMap(wordsOf)
  const inSeries = query.every(
    (word, index) => SMALL_WORDS.has(word) || named[index] || looselyIn(word, series, isLast(index)),
  )
  return inSeries ? Math.min(best, CONTAINS) : best
}

// Whether any result answers the query. True when the query has no words to judge
// by: a title in a script normalizeTitle drops.
export function hasMatch<T>(query: string, results: T[], describe: (result: T) => BookFacts): boolean {
  return hasTier(query, results, describe, CONTAINS)
}

// Whether any result is called what was searched for, or is by the person named,
// rather than only holding the words somewhere.
export function hasNamesake<T>(query: string, results: T[], describe: (result: T) => BookFacts): boolean {
  return hasTier(query, results, describe, NEAR)
}

function hasTier<T>(query: string, results: T[], describe: (result: T) => BookFacts, worst: number): boolean {
  const words = wordsOf(query)
  return words.length === 0
    ? results.length > 0
    : results.some((result) => tierFor(words, describe(result)) <= worst)
}

// The results that answer the query, best first: books called that (most read
// first), then books whose title or series holds it, then other books by the
// authors of the first group — the rest of the series, for "mistborn". The
// catalog's own order is kept within the last two.
//
// Handed back untouched when nothing answers it, so the caller can tell with
// hasMatch and decide.
export function rankByRelevance<T>(query: string, results: T[], describe: (result: T) => BookFacts): T[] {
  if (!hasMatch(query, results, describe)) return results
  const words = wordsOf(query)
  if (words.length === 0) return results

  const judged = results.map((result) => {
    const facts = describe(result)
    return { result, facts, tier: tierFor(words, facts) }
  })
  const authors = new Set(
    judged
      .filter(({ tier }) => tier <= NEAR)
      .flatMap(({ facts }) => facts.creators.map(normalizeName))
      .filter(Boolean),
  )

  return judged
    .filter(
      ({ tier, facts }) => tier < WEAK || facts.creators.some((name) => authors.has(normalizeName(name))),
    )
    .sort((a, b) => a.tier - b.tier || (a.tier <= NEAR ? b.facts.readers - a.facts.readers : 0))
    .map(({ result }) => result)
}
