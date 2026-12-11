import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import { getCatalogProvider, type CatalogSearchResult } from '../../../data/catalog/provider.ts'
import {
  acceptBulk,
  confirmRow,
  discardBatch,
  keepRow,
  loadBatch,
  loadReview,
  loadRows,
  reopenRow,
  repointRow,
  saveBatch,
  setConflictChoice,
  skipRow,
  unacceptBulk,
} from '../../../data/imports/batches.ts'
import { checkTitleUnlocksQuietly } from '../../../data/profileTitles/unlocks.ts'
import { looserQueries, parseBulkKind } from '../../../data/imports/classify.ts'
import { isFeatureEnabled } from '../../../data/featureFlags/flags.ts'
import type { MediaType } from '../../../data/mediaItems.ts'
import type { ImportBatch, User } from '../../../data/schema.ts'
import { displayLabel } from '../../../data/users.ts'
import { requireAuth } from '../../../middleware/auth.ts'
import type { ImportBatchContext, ImportRowContext } from '../../../middleware/context.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { notFound, parseIdParam } from '../../route-params.ts'
import { ImportMatchingPage } from './matching-page.tsx'
import { ImportReviewPage } from './review-page.tsx'

type Found = { ok: true; batch: ImportBatch; displayName: string } | { ok: false; response: Response }

// Every action starts here. loadBatch scopes by user, so a batch id in a URL is
// not on its own authority to read someone else's import.
async function findBatch(context: ImportBatchContext | ImportRowContext): Promise<Found> {
  const auth = context.get(Auth)

  const batch = await loadBatch(context.get(Database), context.params.batchId, auth.identity.id)
  if (!batch) return { ok: false, response: new Response('Not found', { status: 404 }) }

  return { ok: true, batch, displayName: displayLabel(auth.identity) }
}

// Whether a saved import should offer to follow the diary it came from, given
// the feature is on for this member — the caller asks the flag only once this
// says yes, so a page that won't offer costs no query.
//
// Only after a Letterboxd import, and only to someone not already following:
// the CSV has no username in it, so this is the first moment we could ask, and
// the last moment it is obviously about the films they just brought across.
// Books and games have their own importers and no feed behind them.
export function offersFeed(batch: ImportBatch, identity: User): boolean {
  return (
    batch.status === 'done' &&
    batch.source === 'letterboxd' &&
    batch.media_type === 'movie' &&
    identity.letterboxd_username == null
  )
}

// Where a no-JS post lands, so a long review doesn't restart at the top.
const ANCHOR = /^(row-\d+|import-save)$/

function backToReview(batch: ImportBatch, error?: string, anchor?: string): Response {
  const href = routes.profile.imports.review.href({ batchId: batch.id }, { searchParams: { error } })
  const fragment = anchor && ANCHOR.test(anchor) ? `#${anchor}` : ''
  return redirect(`${href}${fragment}`, 303)
}

// The buttons on a review row. 'take' is the conflict notice's word for confirm.
const resolveSchema = f.object({
  action: f.field(s.enum_(['confirm', 'take', 'keep', 'skip', 'reopen', 'repoint'] as const)),
  anchor: f.field(s.defaulted(s.string(), '')),
  external_id: f.field(s.defaulted(s.string(), '').transform((value) => value.trim())),
})

// An unknown kind goes back to the review untouched, as it always has.
const bulkSchema = f.object({
  kind: f.field(s.defaulted(s.string(), '')),
  undo: f.field(s.defaulted(s.string(), '')),
})

// Anything but 'take' keeps what the log already has, the safe reading.
const conflictsSchema = f.object({
  choice: f.field(s.defaulted(s.string(), '').transform((value) => (value === 'take' ? 'take' : 'keep'))),
})

export default createController(routes.profile.imports, {
  middleware: [requireAuth<User>()],
  actions: {
    // Where the upload lands. Redirects straight on to review once matching is
    // done, so the wait page is only ever seen while there is a wait.
    async show(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch, displayName } = found

      const partial = context.url.searchParams.get('partial') === 'reviews' ? 'reviews' : null
      const reviewHref = routes.profile.imports.review.href(
        { batchId: batch.id },
        { searchParams: { partial } },
      )

      if (batch.status === 'review' || batch.status === 'done') {
        return redirect(reviewHref, 303)
      }

      return context.render(
        <ImportMatchingPage
          displayName={displayName}
          noun={mediaTypeUiFor(batch.media_type).plural}
          total={batch.total_rows}
          matched={batch.matched_rows}
          failed={batch.status === 'failed'}
          error={batch.error ?? undefined}
          progressHref={routes.profile.imports.progress.href({ batchId: batch.id })}
          discardHref={routes.profile.imports.discard.href({ batchId: batch.id })}
          reviewHref={reviewHref}
        />,
      )
    },

    // Counts only. The matching page polls this rather than reloading itself,
    // so leaving and coming back costs nothing.
    async progress(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      return Response.json({
        status: batch.status,
        total: batch.total_rows,
        matched: batch.matched_rows,
        error: batch.error ?? null,
      })
    },

    async review(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch, displayName } = found

      if (batch.status === 'matching' || batch.status === 'failed') {
        return redirect(routes.profile.imports.show.href({ batchId: batch.id }), 303)
      }

      const db = context.get(Database)
      const identity = context.get(Auth).identity
      const { model } = await loadReview(db, batch)
      // The flag covers the whole feature, offers included — asking someone to
      // connect something they cannot use would be worse than silence.
      const offerFeed =
        offersFeed(batch, identity) && (await isFeatureEnabled(db, 'letterboxd_feed_sync', identity))

      return context.render(
        <ImportReviewPage
          displayName={displayName}
          batch={batch}
          model={model}
          saved={batch.status === 'done'}
          offerFeed={offerFeed}
          reviewsOnly={context.url.searchParams.get('partial') === 'reviews'}
          error={context.url.searchParams.get('error') ?? undefined}
        />,
      )
    },

    // Feeds the picker. Searched with the row's own title and year, because the
    // year is what tells two same-named films apart, and marked up with any
    // entry another row in this batch already holds.
    async candidates(context: ImportRowContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      const rowId = parseIdParam(context.params.rowId)
      if (rowId == null) return notFound()

      const rows = await loadRows(context.get(Database), batch.id)
      const row = rows.find((candidate) => candidate.id === rowId)
      if (!row) return notFound()

      const provider = getCatalogProvider(batch.media_type as MediaType)
      const typed = context.url.searchParams.get('q')?.trim()
      const queries = typed
        ? [{ query: typed, step: 'typed' as const }]
        : looserQueries(row.raw_title, row.raw_year ?? null)

      let searched = queries[0]!
      let results: CatalogSearchResult[] = []
      for (searched of queries) {
        // What the person typed is free text; the looser queries are spellings of
        // the row's own title.
        results = await provider.search(
          searched.step === 'typed' ? { text: searched.query } : { title: searched.query },
        )
        if (results.length > 0) break
      }

      // Which catalog entries other rows already use, so the picker can say so
      // rather than let someone silently recreate the duplicate they opened it
      // to fix.
      const claimedBy = new Map<string, number>()
      for (const other of rows) {
        if (other.id === row.id || other.matched_external_id == null || other.state === 'skipped') continue
        claimedBy.set(other.matched_external_id, other.row_index)
      }

      return Response.json({
        rowIndex: row.row_index,
        title: row.raw_title,
        year: row.raw_year ?? null,
        query: searched.query,
        step: searched.step,
        suggestedExternalId: row.matched_external_id ?? null,
        candidates: results.slice(0, 8).map((result) => ({
          externalId: result.externalId,
          title: result.title,
          year: result.releaseYear ?? null,
          creator: result.creator ?? null,
          posterUrl: result.posterUrl ?? null,
          claimedByRow: claimedBy.get(result.externalId) ?? null,
        })),
      })
    },

    async resolve(context: ImportRowContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      const rowId = parseIdParam(context.params.rowId)
      if (rowId == null) return notFound()

      const parsed = s.parseSafe(resolveSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      const { action, anchor, external_id: externalId } = parsed.value

      const db = context.get(Database)
      switch (action) {
        case 'confirm':
        case 'take':
          await confirmRow(db, batch, rowId)
          break
        case 'keep':
          await keepRow(db, batch, rowId)
          break
        case 'skip':
          await skipRow(db, batch, rowId)
          break
        case 'reopen':
          await reopenRow(db, batch, rowId)
          break
        case 'repoint': {
          if (!externalId) {
            return backToReview(batch, `Choose a ${mediaTypeUiFor(batch.media_type).singular} first.`)
          }

          const outcome = await repointRow(db, batch, rowId, externalId)
          if (!outcome.ok) return backToReview(batch, outcome.error, anchor)
          break
        }
      }

      return backToReview(batch, undefined, anchor)
    },

    async bulk(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      const db = context.get(Database)
      const parsed = s.parseSafe(bulkSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      const kind = parseBulkKind(parsed.value.kind)
      if (!kind) return backToReview(batch)

      // A toggle: ticked, the same press gives back the rows that accept took.
      if (parsed.value.undo === '1') {
        await unacceptBulk(db, batch, kind)
      } else {
        // Recomputed rather than read from the form, so it takes what the page offered.
        const { model } = await loadReview(db, batch)
        await acceptBulk(db, batch, kind, model.bulk[kind])
      }
      return backToReview(batch)
    },

    async conflicts(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      const parsed = s.parseSafe(conflictsSchema, context.get(FormData))
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      await setConflictChoice(context.get(Database), batch.id, parsed.value.choice)

      return backToReview(batch)
    },

    async save(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      // Saving twice would re-upsert every row over the log it just wrote. This
      // check only spares a round trip: saveBatch's claim is what stops a
      // double submit, and the loser gets null.
      if (batch.status !== 'review') return backToReview(batch)

      const db = context.get(Database)
      const saved = await saveBatch(db, batch)
      if (saved) await checkTitleUnlocksQuietly(db, batch.user_id)
      return backToReview(batch)
    },

    // Abandons an import that isn't saved yet, from either the wait or the
    // review, and lands back on the import page to pick a source again.
    async discard(context: ImportBatchContext) {
      const found = await findBatch(context)
      if (!found.ok) return found.response
      const { batch } = found

      // Refused only once saving has begun, so show sends it wherever it now belongs.
      if (!(await discardBatch(context.get(Database), batch))) {
        return redirect(routes.profile.imports.show.href({ batchId: batch.id }), 303)
      }

      return redirect(routes.profile.import.href(), 303)
    },
  },
})
