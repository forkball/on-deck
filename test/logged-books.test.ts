import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { withLoggedEditions } from '../app/data/catalog/loggedBooks.ts'
import type { CatalogProvider, CatalogSearchResult } from '../app/data/catalog/provider.ts'
import { db, pool } from '../app/data/db.ts'
import { createBatch, loadBatch, loadRows } from '../app/data/imports/batches.ts'
import { matchBatch } from '../app/data/imports/matcher.ts'
import { logInteraction, upsertMediaItem } from '../app/data/mediaItems.ts'
import { INTERACTION_SOURCES, type MediaItem } from '../app/data/schema.ts'
import { deleteImportData, deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp } from './support/db.ts'

// A book logged from Google Books, then found again as Open Library's entry.
describe('a book already logged under the other catalog', { skip: skipWithoutDatabase }, () => {
  const stamp = uniqueStamp()
  let userId: number
  let logged: MediaItem
  let found: MediaItem
  let sequel: MediaItem

  const result = (id: string, title: string, sourceOverride?: string): CatalogSearchResult => ({
    externalId: `${id}-${stamp}`,
    title,
    releaseYear: 1965,
    tags: [],
    posterUrl: null,
    popularity: 1,
    overview: null,
    runtimeMinutes: null,
    creator: 'Frank Herbert',
    creators: ['Frank Herbert'],
    sourceOverride,
  })
  const openLibraryDune = result('open', 'Dune', 'openlibrary')

  before(async () => {
    userId = (await insertUser('logged-books')).id
    logged = await upsertMediaItem(db, 'book', result('google', 'Dune: A Novel'), 'google-books')
    found = await upsertMediaItem(db, 'book', openLibraryDune, 'openlibrary')
    sequel = await upsertMediaItem(db, 'book', result('sequel', 'Dune Messiah'), 'openlibrary')
    await logInteraction(db, userId, logged.id, { status: 'consumed' })
  })

  after(async () => {
    await pool.query('delete from user_media_interactions where user_id = $1', [userId])
    await deleteImportData([userId], [logged.id, found.id, sequel.id])
    await deleteUsers([userId])
    await pool.end()
  })

  it('brings the logged edition into the results', async () => {
    const shown = await withLoggedEditions(db, userId, [found, sequel])
    assert.deepEqual(
      shown.map(({ id }) => id),
      [found.id, sequel.id, logged.id],
    )
    assert.deepEqual(await withLoggedEditions(db, userId, [sequel]), [sequel])
  })

  it('takes a fuller title for a stored row, and never a shorter one', async () => {
    const full = await upsertMediaItem(
      db,
      'book',
      { ...openLibraryDune, title: 'Dune: Part One' },
      'openlibrary',
    )
    assert.equal(full.title, 'Dune: Part One')
    assert.equal((await upsertMediaItem(db, 'book', openLibraryDune, 'openlibrary')).title, 'Dune: Part One')
    await pool.query("update media_items set title = 'Dune' where id = $1", [found.id])
  })

  it('files an imported row, found by ISBN, under the logged edition', async () => {
    const provider = {
      search: async ({ isbn }: { isbn?: string | null }) => (isbn ? [openLibraryDune] : []),
      getById: async () => null,
    } as unknown as CatalogProvider
    const batchId = await createBatch(db, userId, 'book', INTERACTION_SOURCES.manual, [
      {
        rowIndex: 2,
        title: 'Dune (Dune, #1)',
        year: 1965,
        rating: 5,
        disliked: null,
        notes: null,
        consumedAt: null,
        logStatus: 'consumed',
        author: 'Frank Herbert',
        isbn: '9780441013593',
      },
    ])
    await matchBatch(db, (await loadBatch(db, batchId, userId))!, provider)

    const [row] = await loadRows(db, batchId)
    assert.equal(row.media_item_id, logged.id)
    assert.equal(row.state, 'confident')
  })
})
