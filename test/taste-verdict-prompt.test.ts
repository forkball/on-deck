import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { UserLogEntry } from '../app/data/mediaItems.ts'
import type { MediaItem } from '../app/data/schema.ts'
import {
  buildVerdictPrompt,
  itemSignature,
  parseTasteVerdict,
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
        profile: { summary: 'Likes slow science fiction.', liked_tags: [], disliked_tags: [] },
        examples: tasteExamples(log, { logLimit: null, useNotes }, 99),
        item: verdictItemFacts(item({}), 'movie'),
      })
    assert.doesNotMatch(prompt(false), /a private aside/)
    assert.match(prompt(true), /a private aside/)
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
