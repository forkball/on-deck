import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildReview,
  type CatalogEntry,
  type ExistingEntry,
  type StagedRow,
} from '../app/data/imports/review.ts'

let nextId = 1

function row(partial: Partial<StagedRow> = {}): StagedRow {
  const id = partial.id ?? nextId++
  return {
    id,
    rowIndex: id,
    title: 'Heat',
    year: 1995,
    rating: 4.5,
    disliked: null,
    notes: null,
    consumedAt: Date.parse('2024-03-12T00:00:00Z'),
    logStatus: 'consumed',
    author: null,
    state: 'confident',
    reason: 'exact',
    yearDelta: 0,
    mediaItemId: 1,
    matchedExternalId: null,
    alternates: null,
    acceptedBy: null,
    remembered: false,
    updatedAt: 0,
    ...partial,
  }
}

function entry(id: number, title: string, releaseYear: number | null): CatalogEntry {
  return { id, title, releaseYear, creator: null, posterUrl: null }
}

function catalog(...entries: CatalogEntry[]): Map<number, CatalogEntry> {
  return new Map(entries.map((e) => [e.id, e]))
}

function logged(...entries: ExistingEntry[]): Map<number, ExistingEntry> {
  return new Map(entries.map((e) => [e.mediaItemId, e]))
}

describe('buildReview bucketing', () => {
  it('counts a clean row without asking anything of the reader', () => {
    const model = buildReview([row()], catalog(entry(1, 'Heat', 1995)), logged(), 'keep')

    assert.equal(model.confidentCount, 1)
    assert.equal(model.uncertain.length, 0)
    assert.deepEqual(model.counts, { total: 1, save: 1, unchanged: 0, leftOut: 0 })
  })

  it('puts an uncertain row in front of the reader but still saves it', () => {
    const rows = [row({ id: 1, state: 'uncertain', reason: 'year_drift', yearDelta: 29 })]
    const model = buildReview(rows, catalog(entry(1, 'The Thing', 2011)), logged(), 'keep')

    assert.equal(model.uncertain.length, 1)
    // Save by default: doing nothing still logs it.
    assert.equal(model.counts.save, 1)
    assert.equal(model.counts.leftOut, 0)
  })

  it('leaves a not-found row out rather than guessing', () => {
    const rows = [row({ id: 1, state: 'not_found', reason: null, yearDelta: null, mediaItemId: null })]
    const model = buildReview(rows, catalog(), logged(), 'keep')

    assert.equal(model.notFound.length, 1)
    assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 0, leftOut: 1 })
  })

  it('sorts the least certain rows to the top', () => {
    const rows = [
      row({ id: 1, state: 'uncertain', reason: 'year_drift', yearDelta: 1, mediaItemId: 1 }),
      row({ id: 2, state: 'uncertain', reason: 'title_differs', yearDelta: 0, mediaItemId: 2 }),
      row({ id: 3, state: 'uncertain', reason: 'year_drift', yearDelta: 29, mediaItemId: 3 }),
    ]
    const model = buildReview(
      rows,
      catalog(entry(1, 'Kwaidan', 1965), entry(2, 'Solaris', 1972), entry(3, 'The Thing', 2011)),
      logged(),
      'keep',
    )

    assert.deepEqual(
      model.uncertain.map(({ row }) => row.id),
      [2, 3, 1],
    )
  })

  it('counts only the off-by-one tail as bulk acceptable', () => {
    const rows = [
      row({ id: 1, state: 'uncertain', reason: 'year_drift', yearDelta: 1, mediaItemId: 1 }),
      row({ id: 2, state: 'uncertain', reason: 'year_drift', yearDelta: 29, mediaItemId: 2 }),
    ]
    const model = buildReview(
      rows,
      catalog(entry(1, 'Kwaidan', 1965), entry(2, 'The Thing', 2011)),
      logged(),
      'keep',
    )

    assert.deepEqual(model.bulk, { year: [1], subtitle: [], sole: [] })
  })

  it('names the last change made by hand, for the undo line', () => {
    const items = catalog(entry(1, 'Kwaidan', 1965), entry(2, 'Ran', 1985), entry(3, 'Ikiru', 1952))
    const last = (rows: ReturnType<typeof row>[]) =>
      buildReview(rows, items, logged(), 'keep', { since: 100 }).last

    // Matching's own writes don't count.
    assert.equal(last([row({ id: 1, state: 'uncertain', reason: 'year_drift', updatedAt: 90 })]), null)

    const answered = last([
      row({ id: 1, state: 'confirmed', reason: 'year_drift', mediaItemId: 1, updatedAt: 120 }),
      row({ id: 2, state: 'skipped', reason: 'year_drift', mediaItemId: 2, updatedAt: 110 }),
    ])
    assert.equal(answered?.kind === 'answered' && answered.entry.row.id, 1)

    const accepted = last([
      row({
        id: 1,
        state: 'confirmed',
        reason: 'year_drift',
        mediaItemId: 1,
        acceptedBy: 'year',
        updatedAt: 130,
      }),
      row({
        id: 2,
        state: 'confirmed',
        reason: 'year_drift',
        mediaItemId: 2,
        acceptedBy: 'year',
        updatedAt: 130,
      }),
    ])
    assert.deepEqual(accepted, { kind: 'accepted', bulk: 'year', count: 2 })

    const back = last([
      row({ id: 3, state: 'uncertain', reason: 'no_year', year: null, mediaItemId: 3, updatedAt: 140 }),
    ])
    assert.equal(back?.kind === 'back' && back.rows[0]?.id, 3)
    assert.equal(back?.kind === 'back' && back.section, 'no_year')
  })

  it('keeps answered rows under their section, so an answer can be changed', () => {
    const rows = [
      row({ id: 1, state: 'confirmed', reason: 'year_drift', yearDelta: 1, mediaItemId: 1 }),
      row({ id: 2, state: 'skipped', reason: 'no_year', year: null, mediaItemId: 2 }),
      row({ id: 3, state: 'skipped', reason: null, mediaItemId: null }),
      row({ id: 4, state: 'uncertain', reason: 'year_drift', yearDelta: 1, mediaItemId: 3 }),
      row({ id: 5, state: 'confident', reason: 'exact', mediaItemId: 4 }),
    ]
    const model = buildReview(
      rows,
      catalog(
        entry(1, 'Kwaidan', 1965),
        entry(2, 'Suspiria', 1977),
        entry(3, 'Ran', 1985),
        entry(4, 'Heat', 1995),
      ),
      logged(),
      'keep',
    )

    const ids = (key: keyof typeof model.answered) => model.answered[key].map(({ row }) => row.id)
    assert.deepEqual(ids('year_drift'), [1])
    assert.deepEqual(ids('no_year'), [2])
    assert.deepEqual(ids('not_found'), [3])
    assert.deepEqual(ids('title_differs'), [])
    assert.equal(model.answered.year_drift[0]?.item?.title, 'Kwaidan')
  })

  it('lists what each accept took, and not rows confirmed by hand', () => {
    const rows = [
      row({
        id: 1,
        state: 'confirmed',
        reason: 'year_drift',
        yearDelta: 1,
        mediaItemId: 1,
        acceptedBy: 'year',
      }),
      row({ id: 2, state: 'confirmed', reason: 'year_drift', yearDelta: 1, mediaItemId: 2 }),
      row({ id: 3, state: 'uncertain', reason: 'year_drift', yearDelta: 1, mediaItemId: 3 }),
    ]
    const model = buildReview(
      rows,
      catalog(entry(1, 'Kwaidan', 1965), entry(2, 'Ran', 1985), entry(3, 'Ikiru', 1952)),
      logged(),
      'keep',
    )

    assert.deepEqual(model.accepted, { year: [1], subtitle: [], sole: [] })
    // The one still open is offered as usual beside it.
    assert.deepEqual(model.bulk.year, [3])
  })

  it('offers a subtitle added in the same year as a one-tap accept', () => {
    const rows = [
      row({
        id: 1,
        title: 'Birdman',
        year: 2014,
        state: 'uncertain',
        reason: 'title_differs',
        yearDelta: 0,
        mediaItemId: 1,
      }),
      row({
        id: 2,
        title: 'Dune',
        year: 2021,
        state: 'uncertain',
        reason: 'title_differs',
        yearDelta: 3,
        mediaItemId: 2,
      }),
      row({
        id: 3,
        title: 'Solyaris',
        year: 1972,
        state: 'uncertain',
        reason: 'title_differs',
        yearDelta: 0,
        mediaItemId: 3,
      }),
    ]
    const model = buildReview(
      rows,
      catalog(
        entry(1, 'Birdman: A Love Story', 2014),
        entry(2, 'Dune: Part Two', 2024),
        entry(3, 'Solaris', 1972),
      ),
      logged(),
      'keep',
    )

    // Not the one years out, and not a title that is simply different.
    assert.deepEqual(model.bulk, { year: [], subtitle: [1], sole: [] })
  })
})

describe('buildReview conflicts', () => {
  const existing: ExistingEntry = {
    mediaItemId: 1,
    status: 'consumed',
    rating: 4.5,
    disliked: null,
    consumedAt: Date.parse('2023-03-12T00:00:00Z'),
    notes: 'still the best shootout',
  }

  it('raises a row that would overwrite a different rating', () => {
    const model = buildReview(
      [row({ rating: 4, notes: 'still the best shootout' })],
      catalog(entry(1, 'Heat', 1995)),
      logged(existing),
      'keep',
    )

    assert.equal(model.conflicts.length, 1)
    assert.deepEqual(model.conflicts[0].fields.includes('rating'), true)
    // Kept by default, so it is neither a write nor a loss.
    assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 1, leftOut: 0 })
  })

  it('says nothing about a row that agrees with the log', () => {
    const same = row({
      rating: existing.rating,
      notes: existing.notes,
      consumedAt: existing.consumedAt,
    })
    const model = buildReview([same], catalog(entry(1, 'Heat', 1995)), logged(existing), 'keep')

    // The whole reason a re-import of an unchanged export is not 400 decisions.
    assert.equal(model.conflicts.length, 0)
    // And not 400 saves either: it is already there, so it is unchanged.
    assert.deepEqual(model.alreadyLoggedIds, [same.id])
    assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 1, leftOut: 0 })
  })

  it('does not ask again about a guess the log already holds', () => {
    const guess = row({
      state: 'uncertain',
      reason: 'no_year',
      year: null,
      rating: existing.rating,
      notes: existing.notes,
      consumedAt: existing.consumedAt,
    })
    const model = buildReview([guess], catalog(entry(1, 'Heat', 1995)), logged(existing), 'keep')

    assert.equal(model.uncertain.length, 0)
    assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 1, leftOut: 0 })
  })

  it('counts what it wrote once the batch is saved, not what the log now agrees with', () => {
    // After saving, the log matches every written row by construction.
    const same = row({ rating: existing.rating, notes: existing.notes, consumedAt: existing.consumedAt })
    const model = buildReview([same], catalog(entry(1, 'Heat', 1995)), logged(existing), 'keep', {
      saved: true,
    })

    assert.deepEqual(model.alreadyLoggedIds, [])
    assert.equal(model.confidentCount, 1)
    assert.deepEqual(model.counts, { total: 1, save: 1, unchanged: 0, leftOut: 0 })
  })

  it('turns kept conflicts into updates when the import is taken', () => {
    const model = buildReview(
      [row({ rating: 4, notes: existing.notes })],
      catalog(entry(1, 'Heat', 1995)),
      logged(existing),
      'take',
    )

    assert.deepEqual(model.counts, { total: 1, save: 1, unchanged: 0, leftOut: 0 })
  })

  it('honours a row taken by hand over the batch default', () => {
    // Pressing Take on one row has to mean that row, whatever the switch above
    // it says — otherwise the per-row buttons are decoration.
    const rows = [row({ state: 'confirmed', rating: 4, notes: existing.notes })]
    const model = buildReview(rows, catalog(entry(1, 'Heat', 1995)), logged(existing), 'keep')

    assert.equal(model.conflicts.length, 1)
    assert.deepEqual(model.counts, { total: 1, save: 1, unchanged: 0, leftOut: 0 })
  })

  // A Steam row carries a status and nothing else.
  const steamRow = (logStatus: StagedRow['logStatus']) =>
    row({ year: null, yearDelta: null, rating: null, consumedAt: null, notes: null, logStatus })
  const loggedAs = (status: string): ExistingEntry => ({ ...existing, status })

  it('compares a status-only row by status, not by the values it leaves blank', () => {
    // The log has a rating, a date and a note; the row has none of them. That
    // is no disagreement — saving would leave all three alone.
    const model = buildReview(
      [steamRow('consumed')],
      catalog(entry(1, 'Heat', 1995)),
      logged(existing),
      'keep',
    )

    assert.equal(model.conflicts.length, 0)
    assert.equal(model.alreadyLoggedIds.length, 1)
    assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 1, leftOut: 0 })
  })

  it('writes a status-only row that moves the entry along', () => {
    // On the want-to-play list last time, played since.
    const model = buildReview(
      [steamRow('consumed')],
      catalog(entry(1, 'Heat', 1995)),
      logged(loggedAs('want_to_consume')),
      'keep',
    )

    assert.equal(model.conflicts.length, 0)
    assert.deepEqual(model.alreadyLoggedIds, [])
    assert.deepEqual(model.counts, { total: 1, save: 1, unchanged: 0, leftOut: 0 })
  })

  it('never moves an entry back, or off not-interested, for an unstarted row', () => {
    for (const status of ['consumed', 'in_progress', 'not_interested', 'want_to_consume']) {
      const model = buildReview(
        [steamRow('want_to_consume')],
        catalog(entry(1, 'Heat', 1995)),
        logged(loggedAs(status)),
        'keep',
      )
      assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 1, leftOut: 0 }, status)
    }
  })

  it('counts a kept row as unchanged rather than left out', () => {
    const rows = [row({ state: 'kept', rating: 4 })]
    const model = buildReview(rows, catalog(entry(1, 'Heat', 1995)), logged(existing), 'keep')

    // Not written, but not lost either — the log already has it.
    assert.equal(model.conflicts.length, 0)
    assert.deepEqual(model.counts, { total: 1, save: 0, unchanged: 1, leftOut: 0 })
  })

  it('reports a conflict ahead of the match being uncertain', () => {
    const rows = [
      row({ state: 'uncertain', reason: 'year_drift', yearDelta: 1, rating: 4, notes: existing.notes }),
    ]
    const model = buildReview(rows, catalog(entry(1, 'Heat', 1995)), logged(existing), 'keep')

    assert.equal(model.conflicts.length, 1)
    assert.equal(model.uncertain.length, 0)
  })
})

describe('buildReview duplicates', () => {
  it('reads two years apart as two different films and holds the mover back', () => {
    const rows = [
      row({
        id: 41,
        title: 'Solaris',
        year: 1972,
        state: 'confident',
        reason: 'exact',
        yearDelta: 0,
        mediaItemId: 7,
      }),
      row({
        id: 288,
        title: 'Solaris',
        year: 2002,
        state: 'uncertain',
        reason: 'year_drift',
        yearDelta: -30,
        mediaItemId: 7,
      }),
    ]
    const model = buildReview(rows, catalog(entry(7, 'Solaris', 1972)), logged(), 'keep')

    assert.equal(model.duplicates.length, 1)
    const { verdict } = model.duplicates[0]
    assert.equal(verdict.kind, 'different_films')
    if (verdict.kind !== 'different_films') return
    assert.equal(verdict.move.id, 288)
    // Held back rather than overwriting the anchor, until someone decides.
    assert.equal(model.counts.leftOut, 1)
    assert.equal(model.counts.save, 1)
  })

  // A person settled this one, so it is the one to keep and the other moves —
  // however far out it was when it was first flagged.
  it('keeps the row someone settled by hand when two land on one film', () => {
    const rows = [
      row({
        id: 5,
        title: 'Solaris',
        year: 1943,
        state: 'confirmed',
        reason: 'year_drift',
        yearDelta: 29,
        mediaItemId: 7,
      }),
      row({
        id: 6,
        title: 'Solaris',
        year: 1971,
        state: 'uncertain',
        reason: 'year_drift',
        yearDelta: 1,
        mediaItemId: 7,
      }),
    ]
    const model = buildReview(rows, catalog(entry(7, 'Solaris', 1972)), logged(), 'keep')

    const { verdict } = model.duplicates[0]
    assert.equal(verdict.kind, 'different_films')
    if (verdict.kind !== 'different_films') return
    assert.equal(verdict.anchor.id, 5)
    assert.equal(verdict.move.id, 6)
  })

  it('reads the same title and year as one film logged twice', () => {
    const rows = [
      row({ id: 12, title: 'Drive', year: 2011, consumedAt: 1_700_000_000_000, mediaItemId: 9 }),
      row({ id: 210, title: 'Drive', year: 2011, consumedAt: 1_730_000_000_000, mediaItemId: 9 }),
    ]
    const model = buildReview(rows, catalog(entry(9, 'Drive', 2011)), logged(), 'keep')

    const { verdict } = model.duplicates[0]
    assert.equal(verdict.kind, 'repeat')
    if (verdict.kind !== 'repeat') return
    assert.equal(verdict.keep.id, 210)
  })

  it('counts a held-back confident row once, not twice', () => {
    // A confident row that loses a duplicate pair is shown by its duplicate
    // card and written by nothing. Counting it as saved *and* left out made the
    // footer claim more rows than the file had.
    const rows = [
      row({ id: 12, title: 'Drive', year: 2011, consumedAt: 1_700_000_000_000, mediaItemId: 9 }),
      row({ id: 210, title: 'Drive', year: 2011, consumedAt: 1_730_000_000_000, mediaItemId: 9 }),
    ]
    const model = buildReview(rows, catalog(entry(9, 'Drive', 2011)), logged(), 'keep')
    const { total, save, unchanged, leftOut } = model.counts

    assert.equal(save + unchanged + leftOut, total)
    assert.equal(save, 1)
    assert.equal(leftOut, 1)
    // Held back, so it is not one of the rows needing nothing done to it.
    assert.equal(model.confidentCount, 1)
  })

  it('ignores a row already skipped', () => {
    const rows = [row({ id: 1, mediaItemId: 3 }), row({ id: 2, mediaItemId: 3, state: 'skipped' })]
    const model = buildReview(rows, catalog(entry(3, 'Heat', 1995)), logged(), 'keep')

    assert.equal(model.duplicates.length, 0)
    assert.equal(model.counts.leftOut, 1)
  })
})

describe('buildReview what the saved page reports', () => {
  it('counts rows settled by hand apart from clean matches', () => {
    const model = buildReview(
      [row({ mediaItemId: 1 }), row({ state: 'confirmed', reason: 'no_year', mediaItemId: 2 })],
      catalog(entry(1, 'Heat', 1995), entry(2, 'Dune', 2021)),
      new Map(),
      'keep',
    )

    assert.equal(model.confidentCount, 1)
    assert.equal(model.confirmedCount, 1)
    assert.equal(model.counts.save, 2)
  })

  // The summary line counts each row once: a remembered answer that lands on a
  // film already logged is "answered as last time", not also "already in your log".
  it('counts a remembered answer once in the header', () => {
    const already: ExistingEntry = {
      mediaItemId: 1,
      status: 'consumed',
      rating: null,
      disliked: null,
      consumedAt: null,
      notes: null,
    }
    const model = buildReview(
      [
        row({
          id: 1,
          state: 'confirmed',
          reason: 'no_year',
          mediaItemId: 1,
          rating: null,
          consumedAt: null,
          remembered: true,
        }),
        row({ id: 2, state: 'confirmed', reason: 'no_year', mediaItemId: 2, remembered: true }),
        row({ id: 3, state: 'confirmed', reason: 'year_drift', mediaItemId: 3 }),
      ],
      catalog(entry(1, 'Heat', 1995), entry(2, 'Dune', 2021), entry(3, 'Ran', 1985)),
      logged(already),
      'keep',
    )

    assert.deepEqual(model.header, { alreadyLogged: 0, answered: 1, remembered: 2 })
  })

  it('names every row that stays out of the log', () => {
    const missing = row({ state: 'not_found', mediaItemId: null })
    const skipped = row({ state: 'skipped' })
    const model = buildReview([row(), missing, skipped], catalog(entry(1, 'Heat', 1995)), new Map(), 'keep')

    assert.deepEqual(
      model.leftOutRows.map((r) => r.id),
      [missing.id, skipped.id],
    )
    assert.equal(model.counts.leftOut, 2)
  })
})

describe('buildReview sections', () => {
  it('counts what each section started with and what is still open', () => {
    const rows = [
      row({ id: 1, state: 'uncertain', reason: 'no_year', year: null, mediaItemId: 1 }),
      row({ id: 2, state: 'confirmed', reason: 'no_year', year: null, mediaItemId: 2 }),
      row({ id: 3, state: 'confirmed', reason: 'year_drift', yearDelta: 1, mediaItemId: 3 }),
      row({ id: 4, state: 'not_found', reason: null, mediaItemId: null }),
      row({ id: 5, state: 'skipped', reason: null, mediaItemId: null }),
      row({ id: 6, mediaItemId: 6 }),
    ]
    const model = buildReview(
      rows,
      catalog(
        entry(1, 'Heat', 1995),
        entry(2, 'Dune', 2021),
        entry(3, 'Nosferatu', 2024),
        entry(6, 'Drive', 2011),
      ),
      logged(),
      'keep',
    )

    // Year drift is finished but still listed, so the checklist can tick it.
    assert.deepEqual(model.sections, [
      { key: 'no_year', total: 2, open: 1 },
      { key: 'year_drift', total: 1, open: 0 },
      { key: 'not_found', total: 2, open: 1 },
    ])
  })
})
