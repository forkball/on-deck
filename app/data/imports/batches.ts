// Persistence for a staged import: the batch, its rows, and the decisions
// review writes onto them. The rules live in classify.ts and review.ts; this
// module only moves them in and out of the database.

import { and, eq, inList } from 'remix/data-table'

import { pool, type Db } from '../db.ts'
import { getCatalogProvider, upsertCatalogItem } from '../catalog/provider.ts'
import { logInteraction, type LogInteractionInput, type MediaType } from '../mediaItems.ts'
import { parseMediaMetadata } from '../mediaMetadata.ts'
import {
  importBatches,
  importRows,
  mediaItems,
  userMediaInteractions,
  type ImportBatch,
  type ImportBatchStatus,
  type ImportRow,
} from '../schema.ts'
import {
  answerKey,
  isReviewReason,
  parseBulkKind,
  REMEMBERED,
  REVIEW_REASONS,
  type BulkKind,
  type CandidateLike,
  type ConflictChoice,
  type RowState,
} from './classify.ts'
import {
  buildReview,
  type CatalogEntry,
  type ExistingEntry,
  type ReviewModel,
  type StagedRow,
} from './review.ts'
import { planEditionMerge } from './steam.ts'

export interface ParsedRow {
  rowIndex: number
  title: string
  year: number | null
  rating: number | null
  disliked?: boolean | null
  notes?: string | null
  consumedAt: number | null
  logStatus?: LogInteractionInput['status']
  author?: string | null
  isbn?: string | null
}

// The first key of the advisory lock createBatch takes; the second is the member.
// Arbitrary, only distinct from any other two-key lock the app might take.
const CREATE_BATCH_LOCK = 7301

// Answers the batch the rows went into. With `oneAtATime`, a member who already
// has an unfinished import of this type gets that one's id back and nothing is
// written, which is what keeps the one-at-a-time rule (activeBatch) true under a
// double submit: a caller's own activeBatch check is only an early exit, two
// requests can both pass it, and a Steam import spends a round trip to Steam
// between that check and this write.
export async function createBatch(
  db: Db,
  userId: number,
  mediaType: MediaType,
  source: string,
  rows: ParsedRow[],
  { oneAtATime = false }: { oneAtATime?: boolean } = {},
): Promise<string> {
  const id = crypto.randomUUID()
  const now = Date.now()

  // Batch and rows in one transaction, so the worker can never claim a batch
  // whose rows aren't in yet — it would match nothing and send it to review.
  return db.transaction(async (tx) => {
    if (oneAtATime) {
      // Serialises this member's batch creation, so the check below and the
      // insert after it can't interleave with another request's.
      await tx.exec('select pg_advisory_xact_lock($1, $2)', [CREATE_BATCH_LOCK, userId])
      const unfinished = await tx.findOne(importBatches, {
        where: and(eq('user_id', userId), eq('media_type', mediaType), inList('status', UNFINISHED)),
      })
      if (unfinished) return unfinished.id
    }

    await tx.create(importBatches, {
      id,
      user_id: userId,
      media_type: mediaType,
      source,
      status: 'matching',
      total_rows: rows.length,
      matched_rows: 0,
      conflict_choice: 'keep',
      created_at: now,
      updated_at: now,
    })
    // One statement for all rows: a create() per row is a round trip each.
    if (rows.length > 0) {
      await tx.createMany(
        importRows,
        rows.map((row) => ({
          batch_id: id,
          row_index: row.rowIndex,
          raw_title: row.title,
          raw_year: row.year,
          rating: row.rating,
          notes: row.notes ?? null,
          consumed_at: row.consumedAt,
          log_status: row.logStatus ?? 'consumed',
          author: row.author ?? null,
          isbn: row.isbn ?? null,
          created_at: now,
          updated_at: now,
        })),
      )
    }

    return id
  })
}

// Long enough that a slow catalog can't get a live batch declared dead, short
// enough that a machine lost mid-import is picked up rather than stranded.
export const CLAIM_STALE_MS = 2 * 60 * 1000

// `for update skip locked` is what lets several machines drain the queue
// without racing for the same batch — the same approach the recommendation
// worker takes.
export async function claimBatch(db: Db): Promise<ImportBatch | null> {
  const cutoff = Date.now() - CLAIM_STALE_MS

  const { rows } = await pool.query<{ id: string }>(
    `update import_batches
        set claimed_at = $1, updated_at = $1
      where id = (
        select id from import_batches
         where status = 'matching' and (claimed_at is null or claimed_at < $2)
         order by created_at
         for update skip locked
         limit 1
      )
      returning id`,
    [Date.now(), cutoff],
  )

  if (rows.length === 0) return null
  return (await db.find(importBatches, rows[0].id)) ?? null
}

export async function touchClaim(db: Db, batchId: string): Promise<void> {
  const now = Date.now()
  await db.update(importBatches, batchId, { claimed_at: now, updated_at: now })
}

// node-postgres sends a bare array as a Postgres array, which jsonb rejects.
export async function recordMatch(
  db: Db,
  rowId: number,
  result: {
    state: RowState
    reason: string | null
    yearDelta: number | null
    externalId: string | null
    mediaItemId: number | null
    alternates?: CandidateLike[] | null
  },
): Promise<void> {
  await db.update(importRows, rowId, {
    // As the value, not stringified: the table API serializes json columns
    // itself, and a string would be stored as a JSON string.
    alternates: result.alternates ?? null,
    state: result.state,
    reason: result.reason ?? undefined,
    year_delta: result.yearDelta,
    matched_external_id: result.externalId ?? undefined,
    media_item_id: result.mediaItemId,
    updated_at: Date.now(),
  })
}

// The member's answers from their saved imports of this media type: each
// question's row id, keyed by answerKey, latest winning. Only questions a review
// asked (not conflicts), and only where the film is still in the catalog.
export async function loadPastAnswers(
  db: Db,
  userId: number,
  mediaType: MediaType,
): Promise<Map<string, number>> {
  const { rows } = await pool.query<{ id: number; raw_title: string; raw_year: number | null }>(
    `select r.id, r.raw_title, r.raw_year
       from import_rows r
       join import_batches b on b.id = r.batch_id
       join media_items m on m.id = r.media_item_id
      where b.user_id = $1 and b.media_type = $2 and b.status = 'done'
        and r.state = 'confirmed' and (r.reason is null or r.reason = any($3))
      order by r.updated_at`,
    [userId, mediaType, REVIEW_REASONS],
  )
  return new Map(rows.map((row) => [answerKey(row.raw_title, row.raw_year), row.id]))
}

// Settles rows the way the member answered them last time, in one statement:
// each copies its past row's match. Kept in their review section, so they can
// still be changed.
export async function rememberRows(db: Db, pairs: { rowId: number; pastId: number }[]): Promise<void> {
  if (pairs.length === 0) return
  await pool.query(
    `update import_rows r
        set state = 'confirmed', reason = p.reason, year_delta = p.year_delta,
            matched_external_id = p.matched_external_id, media_item_id = p.media_item_id,
            alternates = p.alternates, accepted_by = $3, updated_at = $4
       from unnest($1::int[], $2::int[]) as m(id, past_id)
       join import_rows p on p.id = m.past_id
      where r.id = m.id`,
    [pairs.map((pair) => pair.rowId), pairs.map((pair) => pair.pastId), REMEMBERED, Date.now()],
  )
}

export async function setMatchedCount(db: Db, batchId: string, matched: number): Promise<void> {
  await db.update(importBatches, batchId, {
    matched_rows: matched,
    claimed_at: Date.now(),
    updated_at: Date.now(),
  })
}

// Folds the editions of one game into a single row — the rule is
// planEditionMerge's; this applies it. Only for a source whose rows are copies
// of one thing rather than separate entries (Steam), and run once every row
// has a match, since only then is it known which listings are the same game.
// The batch's counts shrink with it, so the progress and review pages count
// games rather than listings.
export async function mergeEditions(db: Db, batchId: string): Promise<void> {
  const rows = await loadRows(db, batchId)
  const { restatus, drop } = planEditionMerge(
    rows.map((row) => ({
      id: row.id,
      rowIndex: row.row_index,
      state: row.state,
      mediaItemId: row.media_item_id ?? null,
      logStatus: (row.log_status ?? 'consumed') as StagedRow['logStatus'],
    })),
  )
  if (drop.length === 0) return

  const now = Date.now()
  await db.transaction(async (tx) => {
    for (const { id, logStatus } of restatus) {
      await tx.update(importRows, id, { log_status: logStatus, updated_at: now })
    }
    await tx.deleteMany(importRows, { where: and(eq('batch_id', batchId), inList('id', drop)) })
    const remaining = rows.length - drop.length
    await tx.update(importBatches, batchId, {
      total_rows: remaining,
      matched_rows: remaining,
      updated_at: now,
    })
  })
}

export async function finishMatching(db: Db, batchId: string): Promise<void> {
  await db.update(importBatches, batchId, { status: 'review', claimed_at: undefined, updated_at: Date.now() })
}

export async function failBatch(db: Db, batchId: string, message: string): Promise<void> {
  await db.update(importBatches, batchId, {
    status: 'failed',
    error: message,
    claimed_at: undefined,
    updated_at: Date.now(),
  })
}

// Scoped by user on every read: a batch id is a UUID, but guessing is not the
// only way one leaks, and someone else's import is nobody's business.
export async function loadBatch(db: Db, batchId: string, userId: number): Promise<ImportBatch | null> {
  const batch = await db.findOne(importBatches, { where: and(eq('id', batchId), eq('user_id', userId)) })
  return batch ?? null
}

export async function loadRows(db: Db, batchId: string): Promise<ImportRow[]> {
  return db.findMany(importRows, { where: { batch_id: batchId }, orderBy: ['row_index', 'asc'] })
}

function toStagedRow(row: ImportRow): StagedRow {
  return {
    id: row.id,
    rowIndex: row.row_index,
    title: row.raw_title,
    year: row.raw_year ?? null,
    rating: row.rating ?? null,
    disliked: row.disliked ?? null,
    notes: row.notes ?? null,
    consumedAt: row.consumed_at ?? null,
    logStatus: (row.log_status ?? 'consumed') as StagedRow['logStatus'],
    author: row.author ?? null,
    state: row.state as StagedRow['state'],
    reason: (row.reason ?? null) as StagedRow['reason'],
    yearDelta: row.year_delta ?? null,
    mediaItemId: row.media_item_id ?? null,
    matchedExternalId: row.matched_external_id ?? null,
    alternates: readAlternates(row.alternates),
    acceptedBy: parseBulkKind(row.accepted_by),
    remembered: row.accepted_by === REMEMBERED,
    updatedAt: row.updated_at,
  }
}

interface PreviousMatch {
  mediaItemId: number | null
  externalId: string | null
  yearDelta: number | null
}

// Written only by pointRowAt, so it is trusted as that shape.
function readPreviousMatch(value: unknown): PreviousMatch | null {
  return value && typeof value === 'object' ? (value as PreviousMatch) : null
}

// Anything but a non-empty array reads as none.
function readAlternates(value: unknown): CandidateLike[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const valid = value.every(
    (entry) =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof entry.externalId === 'string' &&
      typeof entry.title === 'string' &&
      (entry.releaseYear === null || typeof entry.releaseYear === 'number'),
  )
  return valid ? (value as CandidateLike[]) : null
}

function toCatalogEntry(item: { id: number; title: string; metadata: unknown }): CatalogEntry {
  const { releaseYear, creator, posterUrl } = parseMediaMetadata(item.metadata)
  return {
    id: item.id,
    title: item.title,
    releaseYear: releaseYear ?? null,
    creator: creator ?? null,
    posterUrl: posterUrl ?? null,
  }
}

export async function loadReview(
  db: Db,
  batch: ImportBatch,
): Promise<{ rows: ImportRow[]; model: ReviewModel }> {
  const rows = await loadRows(db, batch.id)
  const staged = rows.map(toStagedRow)

  const itemIds = [...new Set(staged.map((row) => row.mediaItemId).filter((id): id is number => id != null))]

  // Two batched reads rather than one per row — the review page for a 400-row
  // import would otherwise open 800 connections to render.
  const items = itemIds.length === 0 ? [] : await db.findMany(mediaItems, { where: inList('id', itemIds) })
  const interactions =
    itemIds.length === 0
      ? []
      : await db.findMany(userMediaInteractions, {
          where: and(eq('user_id', batch.user_id), inList('media_item_id', itemIds)),
        })

  const itemMap = new Map<number, CatalogEntry>(items.map((item) => [item.id, toCatalogEntry(item)]))
  const existing = new Map<number, ExistingEntry>(
    interactions.map((row) => [
      row.media_item_id,
      {
        mediaItemId: row.media_item_id,
        status: row.status,
        rating: row.rating ?? null,
        disliked: row.disliked ?? null,
        consumedAt: row.consumed_at ?? null,
        notes: row.notes ?? null,
      },
    ]),
  )

  return {
    rows,
    model: buildReview(staged, itemMap, existing, batch.conflict_choice as ConflictChoice, {
      saved: batch.status === 'done',
      since: batch.updated_at,
    }),
  }
}

// Runs a write to a batch's rows or settings only while the batch is still in
// review. The first statement is a `for share` read of the batch row, in the
// same transaction as the write: a save's `review → saving` claim has to wait
// for it, and a decision arriving while a save is running waits on the claim's
// lock and then finds the batch no longer in review. Either the decision lands
// before the save reads the rows, or it lands on nothing — never in between,
// where the save would write the log without it and the page would show it
// applied. data-table has no subquery predicate to put this in the write's own
// where clause, hence a locked read ahead of it.
async function whileInReview(db: Db, batchId: string, write: (tx: Db) => Promise<unknown>): Promise<boolean> {
  return db.transaction(async (tx) => {
    const { rows } = await tx.exec(
      `select 1 from import_batches where id = $1 and status = 'review' for share`,
      [batchId],
    )
    if (!rows || rows.length === 0) return false
    await write(tx)
    return true
  })
}

async function ownedRow(db: Db, batch: ImportBatch, rowId: number): Promise<ImportRow | null> {
  const row = await db.findOne(importRows, { where: and(eq('id', rowId), eq('batch_id', batch.id)) })
  return row ?? null
}

// A decision on one row by hand. It also takes the row out of any bulk accept,
// so unticking that accept leaves it alone.
async function settleRow(db: Db, batch: ImportBatch, rowId: number, state: RowState): Promise<boolean> {
  const row = await ownedRow(db, batch, rowId)
  if (!row) return false

  return whileInReview(db, batch.id, (tx) =>
    tx.update(importRows, row.id, { state, accepted_by: undefined, updated_at: Date.now() }),
  )
}

// Undo for one answer: the row is a question again. A found "couldn't find"
// row goes back to not found.
export async function reopenRow(db: Db, batch: ImportBatch, rowId: number): Promise<boolean> {
  const row = await ownedRow(db, batch, rowId)
  if (!row || (row.state !== 'confirmed' && row.state !== 'skipped')) return false

  const reopened = { accepted_by: undefined, previous_match: null, updated_at: Date.now() }
  if (isReviewReason(row.reason)) {
    const previous = readPreviousMatch(row.previous_match)
    return whileInReview(db, batch.id, (tx) =>
      tx.update(importRows, row.id, {
        ...reopened,
        state: 'uncertain',
        ...(previous && {
          media_item_id: previous.mediaItemId,
          matched_external_id: previous.externalId ?? undefined,
          year_delta: previous.yearDelta,
        }),
      }),
    )
  }
  if (row.reason != null) return false

  return whileInReview(db, batch.id, (tx) =>
    tx.update(importRows, row.id, {
      ...reopened,
      state: 'not_found',
      media_item_id: null,
      matched_external_id: undefined,
    }),
  )
}

export const confirmRow = (db: Db, batch: ImportBatch, rowId: number) =>
  settleRow(db, batch, rowId, 'confirmed')
export const keepRow = (db: Db, batch: ImportBatch, rowId: number) => settleRow(db, batch, rowId, 'kept')
export const skipRow = (db: Db, batch: ImportBatch, rowId: number) => settleRow(db, batch, rowId, 'skipped')

const NOT_IN_REVIEW = 'This import is no longer open for changes.'

export type RepointResult = { ok: true } | { ok: false; error: string }

// Points a staged row at a different catalog entry. Simpler than
// rematchMediaItem, which has to merge interactions and delete the loser: a
// staged row owns no media_items row of its own, so this only changes which one
// it refers to, and nothing is committed until save.
export async function repointRow(
  db: Db,
  batch: ImportBatch,
  rowId: number,
  externalId: string,
): Promise<RepointResult> {
  const row = await ownedRow(db, batch, rowId)
  if (!row) return { ok: false, error: 'That row is not part of this import.' }

  const mediaType = batch.media_type as MediaType
  const provider = getCatalogProvider(mediaType)
  const parsed = provider.parseExternalId(externalId) ?? externalId

  const detail = await provider.getById(parsed)
  if (!detail) return { ok: false, error: provider.lookupFailedError }

  const item = await upsertCatalogItem(db, mediaType, detail, true)
  if (!(await pointRowAt(db, row, item))) return { ok: false, error: NOT_IN_REVIEW }
  return { ok: true }
}

// The write half of repointRow. Keeps the match it replaces (the first one
// only), so undo can put it back.
export async function pointRowAt(
  db: Db,
  row: ImportRow,
  item: { id: number; external_id: string },
): Promise<boolean> {
  return whileInReview(db, row.batch_id, (tx) =>
    tx.update(importRows, row.id, {
      previous_match: row.previous_match ?? {
        mediaItemId: row.media_item_id ?? null,
        externalId: row.matched_external_id ?? null,
        yearDelta: row.year_delta ?? null,
      },
      // Confirmed rather than re-classified: a person picking a film off the
      // shelf is better evidence than the year arithmetic that flagged it.
      // The reason stays: it records which review section the row was settled
      // in. verdictOf treats a confirmed row as settled whatever it says.
      state: 'confirmed',
      accepted_by: undefined,
      year_delta: null,
      matched_external_id: item.external_id,
      media_item_id: item.id,
      updated_at: Date.now(),
    }),
  )
}

// A section's one-tap accept. Each row records which accept took it, so
// unticking gives back exactly those.
export async function acceptBulk(
  db: Db,
  batch: ImportBatch,
  kind: BulkKind,
  rowIds: number[],
): Promise<boolean> {
  if (rowIds.length === 0) return false
  return whileInReview(db, batch.id, (tx) =>
    tx.updateMany(
      importRows,
      { state: 'confirmed', accepted_by: kind, updated_at: Date.now() },
      { where: and(eq('batch_id', batch.id), inList('id', rowIds)) },
    ),
  )
}

export async function unacceptBulk(db: Db, batch: ImportBatch, kind: BulkKind): Promise<boolean> {
  return whileInReview(db, batch.id, (tx) =>
    tx.updateMany(
      importRows,
      { state: 'uncertain', accepted_by: undefined, updated_at: Date.now() },
      { where: and(eq('batch_id', batch.id), eq('state', 'confirmed'), eq('accepted_by', kind)) },
    ),
  )
}

export async function setConflictChoice(db: Db, batchId: string, choice: ConflictChoice): Promise<boolean> {
  return whileInReview(db, batchId, (tx) =>
    tx.update(importBatches, batchId, { conflict_choice: choice, updated_at: Date.now() }),
  )
}

export interface SaveResult {
  saved: number
  unchanged: number
  leftOut: number
}

// The only place an import touches user_media_interactions. Everything before
// this is staging, which is what makes every decision on the review page
// reversible right up to the moment this runs.
//
// One transaction, from claiming the batch to marking it done. The claim is a
// conditional `review → saving` update, so of two saves racing for a batch the
// second waits on the first's row lock and then finds it no longer in review:
// it gets null and writes nothing. And because the log writes and `done` commit
// together, a save that throws — or a machine lost halfway — rolls back to a
// batch still in review, which can be saved again or discarded, rather than one
// stuck in `saving` with half its rows in the log.
//
// Transactional rather than swept for staleness the way the matcher's claims
// are: a save is a few thousand upserts at most with no catalog calls in it, so
// it holds its locks for seconds, and a sweep would have to guess when a slow
// save had died — and leave half a batch in the log when it guessed.
export async function saveBatch(db: Db, batch: ImportBatch): Promise<SaveResult | null> {
  return db.transaction(async (tx) => {
    const claim = await tx.updateMany(
      importBatches,
      { status: 'saving', updated_at: Date.now() },
      { where: and(eq('id', batch.id), eq('status', 'review')) },
    )
    if (claim.affectedRows === 0) return null

    // Read again under the lock: the batch the caller holds was loaded before
    // the claim, and the conflict choice may have changed since.
    const claimed = await tx.find(importBatches, batch.id)
    if (!claimed) return null
    return writeBatch(tx, claimed)
  })
}

async function writeBatch(db: Db, batch: ImportBatch): Promise<SaveResult> {
  const { rows, model } = await loadReview(db, batch)

  const conflicted = new Set(model.conflicts.map(({ row }) => row.id))
  const held = new Set<number>()
  for (const { verdict } of model.duplicates) {
    held.add(verdict.kind === 'different_films' ? verdict.move.id : verdict.drop.id)
  }

  // Already in the log exactly as this file has them: nothing to write. Marked
  // kept — the state for "decided in favour of the log" — so the saved page,
  // which reads the batch back once the log agrees with every row, still
  // counts them as unchanged rather than as saved.
  const alreadyLogged = new Set(model.alreadyLoggedIds)
  if (alreadyLogged.size > 0) {
    await db.updateMany(
      importRows,
      { state: 'kept', updated_at: Date.now() },
      { where: and(eq('batch_id', batch.id), inList('id', model.alreadyLoggedIds)) },
    )
  }

  const writable: ImportRow[] = []

  for (const row of rows) {
    if (
      row.state === 'skipped' ||
      row.state === 'kept' ||
      row.state === 'not_found' ||
      row.state === 'pending'
    )
      continue
    if (row.media_item_id == null) continue
    if (held.has(row.id) || alreadyLogged.has(row.id)) continue
    // A conflict is only written when the batch says take it, or this row was
    // confirmed by hand — which beats the batch default.
    if (conflicted.has(row.id) && batch.conflict_choice === 'keep' && row.state !== 'confirmed') continue
    writable.push(row)
  }

  for (const row of writable) {
    await logInteraction(db, batch.user_id, row.media_item_id as number, {
      status: (row.log_status ?? 'consumed') as LogInteractionInput['status'],
      // Omitted, not null: a blank rating cell is an absence of information,
      // not an instruction to forget what is already there. The same holds for
      // the note — Letterboxd's ratings export carries no review text at all,
      // so passing null here erased notes written by hand.
      rating: row.rating ?? undefined,
      notes: row.notes ?? undefined,
      consumedAt: row.consumed_at ?? undefined,
      // The batch's own name for where the file came from — 'letterboxd' for a
      // CSV export, which is deliberately not the 'letterboxd-feed' the RSS
      // sync writes. An upload is a snapshot of a moment that can't be checked
      // again, so nothing may later conclude a row from it has been removed.
      source: batch.source,
    })
  }

  const now = Date.now()
  await db.update(importBatches, batch.id, { status: 'done', completed_at: now, updated_at: now })

  return { saved: writable.length, unchanged: model.counts.unchanged, leftOut: model.counts.leftOut }
}

// Whether this member has ever brought a library across for this media type.
//
// Asked rather than inferred from how many films are logged, because the
// question is about provenance, not size: someone who logged two hundred films
// by hand has a full log and no imported history, and someone whose export
// held four films has imported history and a tiny one. Only a finished batch
// counts — one abandoned halfway through review wrote nothing.
export async function hasImportedLibrary(db: Db, userId: number, mediaType: MediaType): Promise<boolean> {
  const batch = await db.findOne(importBatches, {
    where: and(eq('user_id', userId), eq('media_type', mediaType), eq('status', 'done')),
  })
  return batch != null
}

// One unfinished import at a time, so a second upload can't quietly orphan the
// batch someone is halfway through reviewing.
const UNFINISHED: ImportBatchStatus[] = ['matching', 'review']

export async function activeBatch(db: Db, userId: number, mediaType: MediaType): Promise<ImportBatch | null> {
  const batch = await db.findOne(importBatches, {
    where: and(eq('user_id', userId), eq('media_type', mediaType), inList('status', UNFINISHED)),
  })
  return batch ?? null
}

// Throws an unsaved import away: the batch and, by cascade, its rows. Staging is
// all there is to lose — nothing reaches the log until saveBatch — so this never
// touches a logged interaction. A failed batch can go too; one saving or done
// cannot: the first is mid-write, the second is the record the import happened.
//
// Conditional in the statement, not just checked beforehand: a discard that
// lands while a save holds the batch waits on its lock, and must then find the
// batch done and leave it, not delete the record of what was just written.
const DISCARDABLE: ImportBatchStatus[] = [...UNFINISHED, 'failed']

export async function discardBatch(db: Db, batch: ImportBatch): Promise<boolean> {
  if (!DISCARDABLE.includes(batch.status)) return false
  const { affectedRows } = await db.deleteMany(importBatches, {
    where: and(eq('id', batch.id), inList('status', DISCARDABLE)),
  })
  return affectedRows > 0
}

// Every import still matching or waiting for review, newest first.
export async function activeBatches(db: Db, userId: number): Promise<ImportBatch[]> {
  return db.findMany(importBatches, {
    where: and(eq('user_id', userId), inList('status', UNFINISHED)),
    orderBy: ['created_at', 'desc'],
  })
}

export { toStagedRow }
