import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { UserLogEntry } from '../app/data/mediaItems.ts'
import type { MediaItem } from '../app/data/schema.ts'
import {
  buildVerdictPrompt,
  itemSignature,
  parseSourceTypes,
  parseTasteVerdict,
  serializeSourceTypes,
  sourcesSignature,
  tasteExamples,
  verdictItemFacts,
} from '../app/data/tasteVerdicts/prompt.ts'

const entry = (over: {
  id: number
  title?: string
  status?: string
  rating?: number | null
  disliked?: boolean | null
  notes?: string | null
}): UserLogEntry =>
  ({
    interaction: {
      status: over.status ?? 'consumed',
      rating: over.rating ?? null,
      disliked: over.disliked ?? null,
      notes: over.notes ?? null,
    },
    item: { id: over.id, title: over.title ?? `Title ${over.id}` },
  }) as unknown as UserLogEntry

const item = (metadata: Record<string, unknown>, title = 'Solaris'): MediaItem =>
  ({ id: 99, title, metadata: JSON.stringify(metadata) }) as unknown as MediaItem

const ALL = { logLimit: null, useNotes: false }

const SCIFI_PROFILE = { summary: 'Likes slow science fiction.', liked_tags: [], disliked_tags: [] }

describe('tasteExamples', () => {
  it('sorts the clear likes from the clear dislikes, leaving the unrated out', () => {
    const { liked, disliked } = tasteExamples(
      [
        entry({ id: 1, title: 'Loved', rating: 5 }),
        entry({ id: 2, title: 'Panned', rating: 1.5 }),
        entry({ id: 3, title: 'Refused', disliked: true }),
        entry({ id: 4, title: 'Passed on', status: 'not_interested' }),
        entry({ id: 5, title: 'Unrated' }),
        entry({ id: 6, title: 'Fine', rating: 3 }),
      ],
      ALL,
      99,
    )
    assert.deepEqual(
      liked.map((row) => row.title),
      ['Loved'],
    )
    assert.deepEqual(
      disliked.map((row) => row.title),
      ['Panned', 'Refused', 'Passed on'],
    )
  })

  // Whatever they said about the title being asked about is not evidence
  // about it.
  it('leaves out the title being asked about', () => {
    const { liked } = tasteExamples([entry({ id: 99, title: 'Solaris', rating: 5 })], ALL, 99)
    assert.deepEqual(liked, [])
  })

  it('reads only as far back as the profile setting allows', () => {
    // Most recent first, as the log arrives.
    const log = [entry({ id: 1, title: 'Recent', rating: 5 }), entry({ id: 2, title: 'Old', rating: 5 })]
    const { liked } = tasteExamples(log, { logLimit: 1, useNotes: false }, 99)
    assert.deepEqual(
      liked.map((row) => row.title),
      ['Recent'],
    )
  })

  it('sends notes only when the member lets the profile use them', () => {
    const log = [entry({ id: 1, rating: 5, notes: 'a private aside' })]
    const prompt = (useNotes: boolean) =>
      buildVerdictPrompt({
        mediaType: 'movie',
        sources: [
          {
            mediaType: 'movie',
            profile: SCIFI_PROFILE,
            examples: tasteExamples(log, { logLimit: null, useNotes }, 99),
          },
        ],
        item: verdictItemFacts(item({}), 'movie'),
      })
    assert.doesNotMatch(prompt(false), /a private aside/)
    assert.match(prompt(true), /a private aside/)
  })

  it('shows and explains how a rewatched title was rated each time', () => {
    const rewatched = {
      ...entry({ id: 1, title: 'Heat', rating: 4 }),
      earlierRatings: [{ rating: 5, disliked: null }],
    }
    const prompt = (log: UserLogEntry[]) =>
      buildVerdictPrompt({
        mediaType: 'movie',
        sources: [{ mediaType: 'movie', profile: SCIFI_PROFILE, examples: tasteExamples(log, ALL, 99) }],
        item: verdictItemFacts(item({}), 'movie'),
      })
    assert.match(prompt([rewatched]), /"ratings_over_time": \[\s*5,\s*4\s*\]/)
    assert.match(prompt([rewatched]), /worn on them/)
    assert.doesNotMatch(prompt([entry({ id: 1, rating: 4 })]), /ratings_over_time/)
  })
})

describe('itemSignature', () => {
  // The signature decides whether a stored answer is still the answer to this
  // title, so it has to move with what the model was shown.
  it('changes with the facts the model reads', () => {
    const base = itemSignature(verdictItemFacts(item({ overview: 'An ocean that thinks.' }), 'movie'))
    assert.equal(base, itemSignature(verdictItemFacts(item({ overview: 'An ocean that thinks.' }), 'movie')))
    assert.notEqual(base, itemSignature(verdictItemFacts(item({ overview: 'A different film.' }), 'movie')))
    assert.notEqual(
      base,
      itemSignature(verdictItemFacts(item({ overview: 'An ocean that thinks.' }, 'Stalker'), 'movie')),
    )
  })

  it('ignores what the model is never shown', () => {
    assert.equal(
      itemSignature(verdictItemFacts(item({ posterUrl: 'a.jpg' }), 'movie')),
      itemSignature(verdictItemFacts(item({ posterUrl: 'b.jpg' }), 'movie')),
    )
  })
})

describe('parseTasteVerdict', () => {
  it('takes only the verdicts there are', () => {
    assert.equal(parseTasteVerdict('love'), 'love')
    assert.equal(parseTasteVerdict('skip'), 'skip')
    assert.equal(parseTasteVerdict('maybe'), null)
    assert.equal(parseTasteVerdict(undefined), null)
  })
})

describe('a verdict judged by other tastes', () => {
  const prompt = (sourceTypes: ('movie' | 'book')[]) =>
    buildVerdictPrompt({
      mediaType: 'book',
      sources: sourceTypes.map((mediaType) => ({
        mediaType,
        profile: { ...SCIFI_PROFILE, summary: `The ${mediaType} summary.` },
        examples: { liked: [], disliked: [] },
      })),
      item: verdictItemFacts(item({}), 'book'),
    })

  it('sends every chosen taste, each under its own medium', () => {
    const text = prompt(['movie', 'book'])
    assert.match(text, /Their taste in movies[\s\S]*The movie summary\./)
    assert.match(text, /Their taste in books[\s\S]*The book summary\./)
  })

  // Otherwise a film profile reads as having nothing to say about a book.
  it('tells the model to read across media only when it has to', () => {
    assert.match(prompt(['movie']), /read across/)
    assert.doesNotMatch(prompt(['book']), /read across/)
  })
})

describe('source types', () => {
  it('store in registry order, each once, however the form sent them', () => {
    assert.equal(serializeSourceTypes(['book', 'movie', 'book']), 'movie,book')
    assert.deepEqual(parseSourceTypes('book,movie'), ['movie', 'book'])
    assert.deepEqual(parseSourceTypes('book,podcast'), ['book'])
  })

  // A stored answer counts as the answer only to the same choice of tastes.
  it('sign the choice of tastes, not only the profiles', () => {
    const movie = { mediaType: 'movie' as const, logSignature: 'a' }
    const book = { mediaType: 'book' as const, logSignature: 'a' }
    assert.notEqual(sourcesSignature([movie]), sourcesSignature([book]))
    assert.notEqual(sourcesSignature([movie]), sourcesSignature([movie, book]))
    assert.equal(sourcesSignature([movie, book]), sourcesSignature([book, movie]))
  })
})
