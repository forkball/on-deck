import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CatalogSearchResult } from '../app/data/catalog/provider.ts'
import type { UserLogEntry } from '../app/data/mediaItems.ts'
import type { ComparisonPick, PicksRound } from '../app/data/promptComparison/compare.ts'
import { lookUpPicks, pickKey } from '../app/data/promptComparison/details.ts'
import {
  changesFor,
  contradicts,
  highestRatedFirst,
  namesMoreSeen,
  parseLevers,
  parseSetups,
  serializeLevers,
  serializeSetups,
} from '../app/data/promptComparison/levers.ts'
import {
  alreadySeenOf,
  differentOf,
  preferredOf,
  scoreboard,
  wantedOf,
} from '../app/data/promptComparison/outcome.ts'

const listed = (...titles: string[]): ComparisonPick[] =>
  titles.map((title) => ({ title, year: 1999, reason: 'r', details: null }))

const round = (over: Partial<PicksRound>): PicksRound => ({
  sides: [[], []],
  alreadySeen: [0, 0],
  order: [0, 1],
  ...over,
})

describe('what a comparison came to', () => {
  it('credits each choice to the side shown under that letter', () => {
    const rounds = [
      [1, 0, 2],
      [2, 1, 0],
      [0, 1, 2],
    ].map((order) => round({ sides: [[], [], []], order }))
    const answers = {
      better: ['A' as const, 'C' as const, 'same' as const],
      wanted: ['0:A:0', '1:A:2', '1:C:0', '2:D:0'],
    }
    assert.deepEqual(preferredOf(rounds, answers), [1, 1, 0])
    assert.deepEqual(wantedOf(rounds, answers), [1, 1, 1])
  })

  it('counts a title once however many rounds repeat it, and every pick already seen', () => {
    const rounds = [
      round({ sides: [listed('Heat', 'Ran'), listed('Heat')], alreadySeen: [5, 1] }),
      round({ sides: [listed('heat', 'Ran'), listed('Tampopo')], alreadySeen: [6, 0] }),
    ]
    assert.deepEqual(differentOf(rounds), [2, 2])
    assert.deepEqual(alreadySeenOf(rounds), [11, 1])
  })
})

describe('levers', () => {
  it('store in one order, each once, dropping what is not a lever', () => {
    assert.equal(serializeLevers(['variety', 'whole', 'variety', 'people']), 'whole,variety')
    assert.deepEqual(parseLevers('whole,variety'), ['whole', 'variety'])
  })

  it('group into setups, without the empty ones and the repeats', () => {
    const stored = serializeSetups([['variety', 'best'], [], ['best', 'variety'], ['whole']])
    assert.equal(stored, 'best,variety|whole')
    assert.deepEqual(parseSetups(stored), [['best', 'variety'], ['whole']])
    assert.equal(serializeSetups([[], ['nonsense']]), '')
  })

  it('change the prompt only by what is ticked', () => {
    assert.deepEqual(changesFor([]), {})
    assert.deepEqual(changesFor(['variety']), { variety: true })
    assert.deepEqual(changesFor(['best']), { highestRatedSeen: 200 })
    assert.ok(changesFor(['whole']).highestRatedSeen! > 200)
    assert.ok(!namesMoreSeen(['variety']) && namesMoreSeen(['best']) && namesMoreSeen(['whole']))
    assert.ok(contradicts(['whole', 'best']) && !contradicts(['whole', 'variety']))
  })

  it('put the highest rated first, the newer of two alike, and the unrated last', () => {
    const log = [3, null, 5, 1, 5].map((rating, id) => ({ interaction: { rating }, item: { id } }))
    const sorted = highestRatedFirst(log as unknown as UserLogEntry[])
    assert.deepEqual(
      sorted.map(({ item }) => item!.id),
      [2, 4, 0, 3, 1],
    )
  })
})

describe('scoreboard', () => {
  it('adds up comparisons of the same change to the same medium, the clearest win first', () => {
    const result = (changed: 'A' | 'B') => ({
      rounds: [round({ order: changed === 'A' ? [1, 0] : [0, 1], alreadySeen: [4, 1] })],
    })
    const chose = (better: 'A' | 'B' | 'same', ...wanted: string[]) => ({ better: [better], wanted })
    const scores = scoreboard([
      { levers: 'whole', mediaType: 'movie', result: result('A'), answers: chose('B') },
      { levers: 'best', mediaType: 'movie', result: result('A'), answers: chose('A', '0:A:0', '0:B:1') },
      { levers: 'best', mediaType: 'movie', result: result('B'), answers: chose('B', '0:B:0') },
      { levers: 'best', mediaType: 'book', result: result('B'), answers: chose('same') },
    ])
    assert.deepEqual(
      scores.map(({ levers, mediaType, won, wanted, alreadySeen }) => [
        levers,
        mediaType,
        won,
        wanted,
        alreadySeen,
      ]),
      [
        ['best', 'movie', { changed: 2, today: 0 }, { changed: 2, today: 1 }, { changed: 2, today: 8 }],
        ['best', 'book', { changed: 0, today: 0 }, { changed: 0, today: 0 }, { changed: 1, today: 4 }],
        ['whole', 'movie', { changed: 0, today: 1 }, { changed: 0, today: 0 }, { changed: 1, today: 4 }],
      ],
    )
  })
})

describe('lookUpPicks', () => {
  it('describes each pick, searching a repeated title once', async () => {
    const pick = (title: string) => ({ title, year: 1995, reason: 'r' })
    const searched: string[] = []
    const found = await lookUpPicks(
      [pick('Heat'), pick('Nothing Like It'), pick('Heat')],
      'movie',
      async (_, query) => {
        searched.push(query.title ?? '')
        return query.title === 'Heat'
          ? [
              {
                externalId: 'heat',
                title: 'Heat',
                releaseYear: 1995,
                posterUrl: '/p.jpg',
                overview: 'About Heat',
                tags: ['crime'],
              } as unknown as CatalogSearchResult,
            ]
          : []
      },
    )
    assert.deepEqual(searched.toSorted(), ['Heat', 'Nothing Like It'])
    assert.deepEqual(
      [...found],
      [[pickKey(pick('Heat')), { posterUrl: '/p.jpg', genres: ['crime'], overview: 'About Heat' }]],
    )
  })
})
