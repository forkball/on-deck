import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { parseListedTitles } from '../app/data/rankings/list.ts'
import {
  buildRankingPrompt,
  readRankingAnswer,
  saidAboutList,
  type RankingItem,
  type RankingMember,
} from '../app/data/rankings/prompt.ts'
import { groupScore, orderForGroup, tastesToRead } from '../app/data/rankings/scoring.ts'
import type { UserLogEntry } from '../app/data/mediaItems.ts'

describe('ordering a list for a group', () => {
  it('scores one person as they scored it', () => {
    assert.equal(groupScore([73]), 73)
  })

  it('puts what everyone would enjoy above what one of them would hate', () => {
    const order = orderForGroup([
      { name: 'divisive', memberScores: { 1: 95, 2: 95, 3: 20 } },
      { name: 'shared', memberScores: { 1: 68, 2: 66, 3: 67 } },
    ])
    assert.deepEqual(
      order.map((item) => item.name),
      ['shared', 'divisive'],
    )
  })

  it('keeps the list order on a tie', () => {
    const order = orderForGroup([
      { name: 'first', memberScores: { 1: 50 } },
      { name: 'second', memberScores: { 1: 50 } },
    ])
    assert.deepEqual(
      order.map((item) => item.name),
      ['first', 'second'],
    )
  })
})

describe('which tastes a list is judged by', () => {
  it('reads those for the media on the list', () => {
    assert.deepEqual(tastesToRead(['movie', 'movie', 'book'], new Set(['movie', 'game'])), ['movie'])
  })

  it('reads across from the others when none of those are logged', () => {
    assert.deepEqual(tastesToRead(['book'], new Set(['movie', 'game'])), ['movie', 'game'])
  })
})

describe('reading a posted list', () => {
  it('splits the medium from the id, dropping repeats and anything else', () => {
    assert.deepEqual(parseListedTitles(['movie:603', 'book:a:b', 'movie:603', 'song:1', 'movie:', '603']), [
      { type: 'movie', externalId: '603' },
      { type: 'book', externalId: 'a:b' },
    ])
  })
})

const item = (mediaItemId: number, title: string): RankingItem => ({
  mediaItemId,
  mediaType: 'movie',
  facts: { title, year: 1999, by: [], genres: [], series: [], overview: null },
})
const member = (userId: number, label: string): RankingMember => ({
  userId,
  label,
  sources: [
    {
      mediaType: 'movie',
      profile: { summary: `${label} likes heists.`, liked_tags: [], disliked_tags: [] },
      examples: { liked: [], disliked: [] },
    },
  ],
  said: [],
})
const items = [item(11, 'Heat'), item(12, 'Ronin')]
const members = [member(7, 'Ana'), member(8, 'Ben')]

describe('asking the model about a list', () => {
  it('names every person and title', () => {
    const prompt = buildRankingPrompt(members, items)
    for (const text of ['Person 1: Ana', 'Person 2: Ben', 'Ben likes heists.', 'Heat', 'Ronin']) {
      assert.ok(prompt.includes(text), text)
    }
  })

  it('leaves out what a member keeps from their profile', () => {
    const log = [
      { item: { id: 11, title: 'Heat' }, interaction: { status: 'consumed', rating: 5, notes: 'secret' } },
      { item: { id: 12, title: 'Ronin' }, interaction: { status: 'consumed', rating: 1, notes: 'secret' } },
    ] as unknown as UserLogEntry[]
    const said = saidAboutList(log, { logLimit: 1, useNotes: false }, new Set([11, 12]))
    assert.deepEqual(
      said.map((entry) => entry.mediaItemId),
      [11],
    )
    assert.ok(!JSON.stringify(said).includes('secret'))
  })

  const scores = (a: number, b: number) => [
    { person_number: 1, score: a },
    { person_number: 2, score: b },
  ]

  it('reads scores back by number, whatever order they came in, within 0 to 100', () => {
    const read = readRankingAnswer(
      {
        titles: [
          { title_number: 2, scores: scores(40, 120), reason: ' Tense. ' },
          { title_number: 1, scores: scores(90, -5), reason: 'Long.' },
        ],
      },
      members,
      items,
    )
    assert.deepEqual(read, [
      { mediaItemId: 11, memberScores: { 7: 90, 8: 0 }, reason: 'Long.' },
      { mediaItemId: 12, memberScores: { 7: 40, 8: 100 }, reason: 'Tense.' },
    ])
  })

  it('refuses an answer that leaves out a title or a person', () => {
    const one = { title_number: 1, scores: scores(50, 50), reason: 'Fine.' }
    assert.equal(readRankingAnswer({ titles: [one] }, members, items), null)
    const partial = { title_number: 2, scores: scores(50, 50).slice(0, 1), reason: 'Fine.' }
    assert.equal(readRankingAnswer({ titles: [one, partial] }, members, items), null)
  })
})
