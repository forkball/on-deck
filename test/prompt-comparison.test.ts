import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CatalogSearchResult } from '../app/data/catalog/provider.ts'
import type { UserLogEntry } from '../app/data/mediaItems.ts'
import { spreadByRating, type VerdictRound } from '../app/data/promptComparison/compare.ts'
import { lookUpPicks, pickKey } from '../app/data/promptComparison/details.ts'

import {
  evidenceFor,
  parseLevers,
  parseSetups,
  serializeLevers,
  serializeSetups,
} from '../app/data/promptComparison/levers.ts'

import {
  distanceFromRatings,
  nearerOf,
  preferredOf,
  scoreboard,
  wantedOf,
} from '../app/data/promptComparison/outcome.ts'
import { findStandouts, withPeopleInCommon } from '../app/data/promptComparison/standouts.ts'
let nextId = 1
const logged = (
  rating: number | null,
  credits: { title?: string; by?: string; cast?: string[]; series?: string; genres?: string[] },
  status = 'consumed',
): UserLogEntry =>
  ({
    interaction: { status, rating, disliked: null, notes: null },
    item: {
      id: nextId++,
      title: credits.title ?? 'T',
      metadata: {
        tags: credits.genres ?? [],
        creator: credits.by ?? null,
        cast: (credits.cast ?? []).map((name) => ({ name, character: null })),
        series: credits.series ? [credits.series] : [],
      },
    },
  }) as unknown as UserLogEntry

describe('findStandouts', () => {
  it('names who is rated above and below the average, with how often', () => {
    const log = [
      logged(5, { by: 'Denis Villeneuve' }),
      logged(5, { by: 'Denis Villeneuve' }),
      logged(1, { by: 'Uwe Boll' }),
      logged(1, { by: 'Uwe Boll' }),
      logged(5, { by: 'Seen Once' }),
      logged(5, { by: 'Turned Down' }, 'not_interested'),
      logged(5, { by: 'Turned Down' }, 'not_interested'),
    ]
    assert.deepEqual(findStandouts(log, ['creator', 'cast']), {
      above: ['Denis Villeneuve (made 2 rated, average 5.0)'],
      below: ['Uwe Boll (made 2 rated, average 1.0)'],
    })
  })

  it('counts a series once, so a franchise does not make its cast favourites', () => {
    const franchise = Array.from({ length: 5 }, () => logged(5, { cast: ['Lead'], series: 'Saga' }))
    assert.equal(findStandouts([...franchise, logged(1, {})], ['cast']), null)
  })

  it('is null for a log with nothing judged', () => {
    assert.equal(findStandouts([logged(null, { by: 'Anyone' })], ['creator']), null)
  })
})

describe('withPeopleInCommon', () => {
  it('keeps the judged titles that share someone, whatever each did on them', () => {
    const made = logged(5, { by: 'Greta Gerwig' })
    const stars = logged(2, { cast: ['Greta  Gerwig'] })
    const log = [
      made,
      stars,
      logged(4, { by: 'Nobody Else' }),
      logged(null, { by: 'Unrated Twice' }),
      logged(4, { by: 'Unrated Twice' }),
      logged(4, { by: '黒澤明' }),
      logged(4, { by: '宮崎駿' }),
    ]
    assert.deepEqual(withPeopleInCommon(log), [made, stars])
  })
})

describe('spreadByRating', () => {
  it('takes one from every step up the scale, and not always the same', () => {
    const cases = Array.from({ length: 40 }, (_, n) => ({ value: (n * 7) % 40 }))
    const runs = Array.from({ length: 20 }, () => spreadByRating(cases, 4).map(({ value }) => value))
    for (const run of runs)
      assert.deepEqual(
        run.map((value) => Math.floor(value / 10)),
        [0, 1, 2, 3],
      )
    assert.ok(new Set(runs.map(String)).size > 1)
    assert.equal(spreadByRating(cases, 60).length, 40)
  })
})

describe('what a comparison came to', () => {
  const round = (rating: number | null): VerdictRound => ({
    title: 'T',
    year: null,
    posterUrl: null,
    rating,
    inCommon: [],
    sides: [
      { verdict: 'mixed', reason: '' },
      { verdict: 'love', reason: '' },
      { verdict: 'skip', reason: '' },
    ],
  })
  const rounds = [round(5), round(4), round(null)]

  it('credits each choice to the side shown under that letter', () => {
    const picks = [
      [1, 0, 2],
      [2, 1, 0],
      [0, 1, 2],
    ].map((order) => ({ sides: [[], [], []], order }))
    const answers = {
      better: ['A' as const, 'C' as const, 'same' as const],
      wanted: ['0:A:0', '1:A:2', '1:C:0', '2:D:0'],
    }
    assert.deepEqual(preferredOf(picks, answers), [1, 1, 0])
    assert.deepEqual(wantedOf(picks, answers), [1, 1, 1])
  })

  it('measures verdicts against the ratings, a bare dislike counting as a low one', () => {
    assert.deepEqual(distanceFromRatings(rounds), [(2 + 1 + 1.5) / 3, (0 + 1 + 3.5) / 3, (3.5 + 2.5 + 0) / 3])
    assert.deepEqual(nearerOf(rounds, 1), { changed: 1, today: 1 })
    assert.deepEqual(nearerOf(rounds, 2), { changed: 1, today: 2 })
  })

  it('scores verdicts without being answered, averaging over every title', () => {
    const scored = (of: VerdictRound[]) => ({
      levers: 'people|effort',
      mediaType: 'movie' as const,
      result: { kind: 'verdict' as const, added: [], rounds: of },
      answers: null,
    })
    const [people] = scoreboard([scored(rounds), scored([round(5)])])
    assert.deepEqual([people.levers, people.rounds, people.won], ['people', 4, { changed: 2, today: 1 }])
    assert.deepEqual(people.distance, { changed: 4.5 / 4, today: 6.5 / 4 })
  })
})

describe('levers', () => {
  const EVIDENCE = ['people', 'titles', 'genres', 'recent'] as const

  it('store in one order, each once, dropping what is not a lever', () => {
    assert.equal(serializeLevers(['titles', 'people', 'titles', 'nonsense']), 'people,titles')
    assert.deepEqual(parseLevers('people,titles'), ['people', 'titles'])
  })

  it('group into setups, without the empty ones and the repeats', () => {
    const stored = serializeSetups([['titles', 'people'], [], ['people', 'titles'], ['effort']])
    assert.equal(stored, 'people,titles|effort')
    assert.deepEqual(parseSetups(stored), [['people', 'titles'], ['effort']])
    assert.equal(serializeSetups([[], ['nonsense']]), '')
  })

  it('send the ends of the scale by name, and the newest first', () => {
    const log = [
      logged(3, { title: 'Newest' }),
      logged(5, { title: 'Best' }),
      logged(null, { title: 'Unrated' }),
      logged(1, { title: 'Worst' }),
      logged(4, { title: 'Good' }),
    ]
    assert.deepEqual(
      evidenceFor('titles', log, 'picks')?.shown.map(({ lines }) => lines),
      [['Best: 5', 'Good: 4'], ['Worst: 1']],
    )
    assert.deepEqual(evidenceFor('recent', log, 'picks')?.shown[0].lines, [
      'Newest: 3',
      'Best: 5',
      'Worst: 1',
      'Good: 4',
    ])
  })

  it('put what they show on the page in the prompt', () => {
    const log = [
      ...Array.from({ length: 4 }, () => logged(5, { by: 'Ann Maker', genres: ['western'] })),
      ...Array.from({ length: 4 }, () => logged(1, { by: 'Bob Maker', genres: ['musical'] })),
    ]
    for (const lever of EVIDENCE) {
      const evidence = evidenceFor(lever, log, 'picks')
      assert.ok(evidence, lever)
      const prompt = JSON.stringify(evidence.prompt)
      for (const line of evidence.shown.flatMap(({ lines }) => lines)) assert.ok(prompt.includes(line), line)
    }
  })

  it('never ask a verdict to suggest anything', () => {
    const log = Array.from({ length: 8 }, (_, n) => logged(n < 4 ? 5 : 1, { genres: [n < 4 ? 'a' : 'b'] }))
    for (const lever of ['titles', 'genres', 'recent'] as const) {
      assert.doesNotMatch(JSON.stringify(evidenceFor(lever, log, 'verdict')!.prompt), /suggest/i)
    }
  })

  it('have nothing to say about a log with nothing judged', () => {
    for (const lever of EVIDENCE) {
      assert.equal(evidenceFor(lever, [logged(null, { by: 'Anyone', genres: ['western'] })], 'picks'), null)
    }
  })
})

describe('scoreboard', () => {
  it('adds up comparisons of the same change to the same medium, the clearest win first', () => {
    const result = (changed: 'A' | 'B') => ({
      kind: 'picks' as const,
      added: [],
      rounds: [{ sides: [[], []], order: changed === 'A' ? [1, 0] : [0, 1] }],
    })
    const chose = (better: 'A' | 'B' | 'same', ...wanted: string[]) => ({ better: [better], wanted })
    const scores = scoreboard([
      { levers: 'people', mediaType: 'movie', result: result('A'), answers: chose('B') },
      { levers: 'titles', mediaType: 'movie', result: result('A'), answers: chose('A', '0:A:0', '0:B:1') },
      { levers: 'titles', mediaType: 'movie', result: result('B'), answers: chose('B', '0:B:0') },
      { levers: 'titles', mediaType: 'book', result: result('B'), answers: chose('same') },
    ])
    assert.deepEqual(
      scores.map(({ levers, mediaType, won, wanted }) => [levers, mediaType, won, wanted]),
      [
        ['titles', 'movie', { changed: 2, today: 0 }, { changed: 2, today: 1 }],
        ['titles', 'book', { changed: 0, today: 0 }, { changed: 0, today: 0 }],
        ['people', 'movie', { changed: 0, today: 1 }, { changed: 0, today: 0 }],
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
