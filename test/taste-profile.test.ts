import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { pool, db } from '../app/data/db.ts'
import { IncompleteAnswerError } from '../app/data/recommendations/claude.ts'
import { GenerationError } from '../app/data/recommendations/errors.ts'
import { fingerprintLog, hasMovedOn } from '../app/data/recommendations/logChanges.ts'
import {
  buildProfilePrompt,
  canStandIn,
  ensureTasteProfile,
  logSignature,
  profilePromptRows,
  upsertTasteProfile,
  writeProfile,
} from '../app/data/recommendations/tasteProfile.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp } from './support/db.ts'

type Entry = Parameters<typeof logSignature>[0][number]

const entry = (
  over: {
    id?: number
    title?: string
    status?: string
    rating?: number | null
    disliked?: boolean | null
    notes?: string | null
    // Each earlier time through as [rating, disliked], oldest first.
    earlier?: [number | null, boolean | null][]
  } = {},
): Entry =>
  ({
    ...(over.earlier
      ? { earlierRatings: over.earlier.map(([rating, disliked]) => ({ rating, disliked })) }
      : {}),
    interaction: {
      status: over.status ?? 'consumed',
      rating: over.rating ?? null,
      disliked: over.disliked ?? null,
      notes: over.notes ?? null,
    },
    item: { id: over.id ?? 1, title: over.title ?? 'Dune' },
  }) as unknown as Entry

const ALL = { logLimit: null, useNotes: true }

// The signature is the cache key for a paid model call: too loose and someone
// reads a stale profile, too tight and every run re-buys one.
describe('logSignature', () => {
  it('is stable for an unchanged log', () => {
    assert.equal(logSignature([entry()], ALL), logSignature([entry()], ALL))
  })

  it('ignores row order, which carries no meaning to the prompt', () => {
    const a = [entry({ id: 1, title: 'Dune' }), entry({ id: 2, title: 'Solaris' })]
    const b = [entry({ id: 2, title: 'Solaris' }), entry({ id: 1, title: 'Dune' })]
    assert.equal(logSignature(a, ALL), logSignature(b, ALL))
  })

  it('changes when a title is rematched, though no interaction row moved', () => {
    assert.notEqual(
      logSignature([entry({ title: 'Dune' })], ALL),
      logSignature([entry({ title: 'Dune: Part Two' })], ALL),
    )
  })

  it('changes on rating, verdict and status', () => {
    const base = logSignature([entry()], ALL)
    assert.notEqual(base, logSignature([entry({ rating: 4 })], ALL))
    assert.notEqual(base, logSignature([entry({ disliked: true })], ALL))
    assert.notEqual(base, logSignature([entry({ status: 'want_to_consume' })], ALL))
  })

  it('changes when a title is finished again, and not for one finished once', () => {
    const once = logSignature([entry({ rating: 4 })], ALL)
    assert.equal(once, logSignature([entry({ rating: 4, earlier: [] })], ALL))
    assert.notEqual(once, logSignature([entry({ rating: 4, earlier: [[4, null]] })], ALL))
    assert.notEqual(
      logSignature([entry({ rating: 4, earlier: [[5, null]] })], ALL),
      logSignature([entry({ rating: 4, earlier: [[3, null]] })], ALL),
    )
  })

  it('changes when the settings change, since they decide what the prompt holds', () => {
    const log = [entry(), entry({ id: 2 })]
    assert.notEqual(logSignature(log, ALL), logSignature(log, { logLimit: 1, useNotes: true }))
    assert.notEqual(logSignature(log, ALL), logSignature(log, { logLimit: null, useNotes: false }))
  })

  it('ignores an edited note when notes are not sent', () => {
    const off = { logLimit: null, useNotes: false }
    assert.equal(logSignature([entry({ notes: 'a' })], off), logSignature([entry({ notes: 'b' })], off))
  })

  it('ignores an entry beyond the limit, which never reaches the prompt', () => {
    const settings = { logLimit: 1, useNotes: true }
    const a = [entry({ id: 1 }), entry({ id: 2, title: 'Solaris' })]
    const b = [entry({ id: 1 }), entry({ id: 3, title: 'Stalker' })]
    assert.equal(logSignature(a, settings), logSignature(b, settings))
  })
})

// The settings are applied in code, never described to the model: what someone
// withheld must be absent from the request, not something it is asked to ignore.
describe('buildProfilePrompt', () => {
  const log = [
    entry({ id: 1, title: 'Dune', notes: 'KEPT-NOTE' }),
    entry({ id: 2, title: 'WITHHELD-TITLE', notes: 'WITHHELD-NOTE' }),
  ]

  it('omits notes entirely when they are turned off', () => {
    const settings = { logLimit: null, useNotes: false }
    const prompt = buildProfilePrompt(profilePromptRows(log, settings), 'movie', settings)
    assert.ok(!prompt.includes('KEPT-NOTE'))
    assert.ok(!prompt.includes('WITHHELD-NOTE'))
    assert.ok(!prompt.includes('notes'), 'the field list must not promise notes that were not sent')
  })

  it('omits entries beyond the limit', () => {
    const settings = { logLimit: 1, useNotes: true }
    const prompt = buildProfilePrompt(profilePromptRows(log, settings), 'movie', settings)
    assert.ok(prompt.includes('Dune'))
    assert.ok(!prompt.includes('WITHHELD-TITLE'))
    assert.ok(!prompt.includes('WITHHELD-NOTE'))
  })

  it('gives each entry a line, leaving out what is empty', () => {
    const rows = [
      entry({ title: 'Dune' }),
      entry({ title: 'Solaris', rating: 4, disliked: false, notes: 'Slow.' }),
    ]
    const prompt = buildProfilePrompt(profilePromptRows(rows, ALL), 'movie', ALL)
    assert.ok(
      prompt.includes(
        '\n{"title":"Dune","status":"consumed"}\n{"title":"Solaris","status":"consumed","rating":4,"notes":"Slow."}\n',
      ),
    )
  })

  it("shows a repeated title's ratings in order, oldest first, and explains them", () => {
    const rows = [
      entry({
        title: 'Heat',
        rating: 3,
        earlier: [
          [4.5, null],
          [null, null],
        ],
      }),
      entry({ id: 2, title: 'Cats', disliked: true, earlier: [[2, null]] }),
    ]
    const prompt = buildProfilePrompt(profilePromptRows(rows, ALL), 'movie', ALL)
    assert.ok(
      prompt.includes(
        '{"title":"Heat","status":"consumed","rating":3,"ratings_over_time":[4.5,"unrated",3]}',
      ),
    )
    assert.ok(prompt.includes('"ratings_over_time":[2,"disliked"]'))
    assert.ok(prompt.includes('worn on them'))
  })

  it('says nothing of trajectories when no title was finished twice', () => {
    const rows = [entry({ title: 'Heat', rating: 3, earlier: [] })]
    const prompt = buildProfilePrompt(profilePromptRows(rows, ALL), 'movie', ALL)
    assert.ok(!prompt.includes('ratings_over_time'))
    assert.deepEqual(Object.keys(profilePromptRows(rows, ALL)[0]), [
      'title',
      'status',
      'rating',
      'disliked',
      'notes',
    ])
  })

  it('says more exists further back, without sending it', () => {
    const settings = { logLimit: 1, useNotes: true }
    const prompt = buildProfilePrompt(profilePromptRows(log, settings), 'movie', settings)
    assert.ok(prompt.includes('further back'))
  })
})

const WRITTEN = { summary: 'Likes sand.', liked_tags: ['epic'], disliked_tags: [] }
const cutOff = () => new IncompleteAnswerError('profile.model', 'max_tokens')

describe('writeProfile', () => {
  const big = Array.from({ length: 400 }, (_, i) => entry({ id: i, title: `Film ${i}.` }))

  it('asks again with the newest entries when the answer is cut off', async () => {
    const prompts: string[] = []
    const profile = await writeProfile(big, 'movie', ALL, async (prompt) => {
      prompts.push(prompt)
      if (prompts.length === 1) throw cutOff()
      return WRITTEN
    })
    assert.equal(profile, WRITTEN)
    assert.match(prompts[0], /Film 399\./)
    assert.match(prompts[1], /Film 299\./)
    assert.doesNotMatch(prompts[1], /Film 300\./)
    assert.match(prompts[1], /300 most recently updated/)
  })

  it('never sends more on the retry than the member allows', async () => {
    const prompts: string[] = []
    await writeProfile(big, 'movie', { logLimit: 10, useNotes: false }, async (prompt) => {
      prompts.push(prompt)
      if (prompts.length === 1) throw cutOff()
      return WRITTEN
    })
    assert.equal(prompts[1], prompts[0])
  })

  it('asks twice at most, and once when asking for less could not help', async () => {
    for (const [error, expected] of [
      [cutOff(), 2],
      [new Error('overloaded'), 1],
    ] as const) {
      let asked = 0
      await assert.rejects(
        writeProfile(big, 'movie', ALL, () => {
          asked++
          return Promise.reject(error)
        }),
        error,
      )
      assert.equal(asked, expected)
    }
  })
})

describe('ensureTasteProfile', { skip: skipWithoutDatabase }, () => {
  let userId = 0
  let itemId = 0
  const fail = () => Promise.reject(new Error('down'))

  before(async () => {
    userId = (await insertUser('profile')).id
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, 'Dune', '{}', 0) returning id`,
      [uniqueStamp()],
    )
    itemId = rows[0].id
    await pool.query(
      `insert into user_media_interactions (user_id, media_item_id, status, rating, created_at, updated_at)
       values ($1, $2, 'consumed', 3, 0, 0)`,
      [userId, itemId],
    )
  })

  after(async () => {
    await pool.query('delete from user_taste_profiles where user_id = $1', [userId])
    await deleteUsers([userId])
    await pool.query('delete from media_items where id = $1', [itemId])
  })

  it('falls back to the last profile only under the settings it was written with', async () => {
    await assert.rejects(ensureTasteProfile(db, userId, 'movie', ALL, fail), GenerationError)

    const first = await ensureTasteProfile(db, userId, 'movie', ALL, () => Promise.resolve(WRITTEN))
    assert.equal(first.regenerated, true)

    await pool.query('update user_media_interactions set rating = 5 where user_id = $1', [userId])
    const standIn = await ensureTasteProfile(db, userId, 'movie', ALL, fail)
    assert.equal(standIn.summary, WRITTEN.summary)
    assert.equal(standIn.regenerated, false)
    assert.equal(standIn.logSignature, first.logSignature)
    assert.equal(standIn.log[0].interaction.rating, 5)

    await assert.rejects(
      ensureTasteProfile(db, userId, 'movie', { ...ALL, useNotes: false }, fail),
      GenerationError,
    )

    const next = await ensureTasteProfile(db, userId, 'movie', ALL, () =>
      Promise.resolve({ ...WRITTEN, summary: 'New.' }),
    )
    assert.equal(next.summary, 'New.')
  })
})

describe('hasMovedOn', () => {
  const log = Array.from({ length: 400 }, (_, i) =>
    entry({ id: i + 1, rating: 3, notes: i === 0 ? 'Mine' : null }),
  )
  const before = fingerprintLog(log, ALL)
  const rerated = (count: number) =>
    log.map((row, i) => (i > 0 && i <= count ? entry({ id: i + 1, rating: 5 }) : row))

  it('waits for enough changes to matter', () => {
    assert.equal(hasMovedOn(before, log, ALL), false)
    assert.equal(hasMovedOn(before, rerated(9), ALL), false)
    assert.equal(hasMovedOn(before, rerated(10), ALL), true)
    assert.equal(hasMovedOn(before, [entry({ id: 999 }), ...log], ALL), false)
  })

  it('needs only one change in a small log', () => {
    const small = log.slice(0, 20)
    assert.equal(hasMovedOn(fingerprintLog(small, ALL), [entry({ id: 999 }), ...small], ALL), true)
  })

  it('does not wait when something is taken back', () => {
    assert.equal(hasMovedOn(before, log.slice(1), ALL), true)
    const withNote = (notes: string | null) => [entry({ id: 1, rating: 3, notes }), ...log.slice(1)]
    assert.equal(hasMovedOn(before, withNote(null), ALL), true)
    assert.equal(hasMovedOn(before, withNote('Edited'), ALL), true)
  })

  it('counts finishing a title again as a change', () => {
    const small = log.slice(0, 20)
    assert.equal(
      hasMovedOn(
        fingerprintLog(small, ALL),
        small.map((row) => ({ ...row, earlierRatings: [] })),
        ALL,
      ),
      false,
    )
    const rewatched = [
      { ...small[1], earlierRatings: [{ rating: 3, disliked: null }] },
      ...small.slice(2),
      small[0],
    ]
    assert.equal(hasMovedOn(fingerprintLog(small, ALL), rewatched, ALL), true)
  })

  it('does not take an entry pushed past the limit for a removed one', () => {
    const settings = { logLimit: 100, useNotes: true }
    const written = fingerprintLog(log, settings)
    assert.equal(hasMovedOn(written, [entry({ id: 999 }), ...log], settings), false)
  })
})

describe('canStandIn', () => {
  it('refuses a profile that does not say what it was written from', () => {
    const profile = { summary: 'x', profile: '{"liked_tags":[],"disliked_tags":[]}' }
    assert.equal(canStandIn(profile as Parameters<typeof canStandIn>[0], ALL), false)
  })
})

describe('upsertTasteProfile', { skip: skipWithoutDatabase }, () => {
  it('lets two features write the same first profile at once', async () => {
    const user = await insertUser(`profile-race-${uniqueStamp()}`)
    try {
      const write = (summary: string) =>
        upsertTasteProfile(db, user.id, 'movie', { summary, liked_tags: [], disliked_tags: [] })
      await Promise.all(['one', 'two', 'three'].map(write))
      await write('last')
      const { rows } = await pool.query('select summary from user_taste_profiles where user_id = $1', [
        user.id,
      ])
      assert.deepEqual(rows, [{ summary: 'last' }])
    } finally {
      await deleteUsers([user.id])
    }
  })
})
