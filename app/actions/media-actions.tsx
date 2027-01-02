import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { redirect } from 'remix/response/redirect'

import {
  backfillCatalogDetail,
  getCatalogProvider,
  rematchCatalogItem,
  searchAndImport,
  suggestCatalog,
  upsertCatalogItem,
} from '../data/catalog/provider.ts'
import { arrangeBookResults, collapseEditions, type SearchEntry } from '../data/catalog/editions.ts'
import { bookCredit, withLoggedEditions } from '../data/catalog/loggedBooks.ts'
import { upsertSeriesItem } from '../data/catalog/series.ts'
import { listConsumptions } from '../data/consumptions.ts'
import type { Db } from '../data/db.ts'
import {
  getMediaItemDetail,
  getUserInteractionForItem,
  getUserInteractionsForItems,
  logInteraction,
} from '../data/mediaItems.ts'
import { sameDay } from '../data/imports/classify.ts'
import { checkTitleUnlocksQuietly } from '../data/profileTitles/unlocks.ts'
import {
  getTasteVerdictAllowance,
  recordTasteVerdict,
  spentAllowance,
} from '../data/recommendations/dailyLimit.ts'
import { describeMissingLogs, findMembersMissingSourceLogs } from '../data/recommendations/missingLogs.ts'
import { askTasteVerdict, loadTasteVerdict } from '../data/tasteVerdicts/verdicts.ts'
import { INTERACTION_SOURCES, type MediaItem, type User } from '../data/schema.ts'
import type { AuthedControllerContext, MediaItemControllerContext } from '../middleware/context.ts'
import { parseLogForm } from './log-form.ts'
import { notFound, parseIdParam } from './route-params.ts'
import { displayLabel } from '../data/users.ts'
import { formatDuration, logger } from '../log.ts'
import { MEDIA_TYPE_UI, parseMediaOrder, parseMediaTypes, type ActiveMediaType } from '../mediaTypes.ts'
import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import { loadWatchProviders } from '../data/watchProviders.ts'
import { guessWatchRegion, parseWatchRegion } from '../data/watchRegion.ts'
import { LOG_TIME_FRAME } from '../ui/components/consumption-times.tsx'
import { LogTimePanel } from '../ui/components/log-time-panel.tsx'
import { MediaDetailPage } from '../ui/pages/media-detail-page.tsx'
import { MediaSearchPage, type SearchResult } from '../ui/pages/media-search-page.tsx'
import { formReturnPath, RETURN_TO_PARAM, withReturnTo, withSearchParams } from '../ui/back-link.ts'
import { capitalize } from '../ui/shared/capitalize.ts'

const SUGGESTION_LIMIT = 6

const searchLog = logger('search')

const verdictLog = logger('verdict')

// Thrown from inside askTasteVerdict when it needs the model and today's
// allowance is spent, so the stored answer is still served when it is current.
class VerdictLimitReached extends Error {}

const SEARCH_INITIAL_VISIBLE = 10

// Which of the member's tastes to judge the title by: the form's checkboxes.
const verdictSchema = f.object({
  source: f.fields(s.array(s.string()).transform(parseMediaTypes)),
})

// The pasted catalog link. Left empty, it is refused below with the provider's
// hint rather than a bare 400, since that is the mistake it most likely is.
const rematchSchema = f.object({
  catalog_link: f.field(s.defaulted(s.string(), '')),
})

// Written out rather than inferred. createController derives action types from
// the concrete route map, and routes.movies.show and routes.tv.show are
// different generic instantiations, so a factory generic over the route map
// can't typecheck — which is what left these handlers on `any`.
//
// The context types name only what these handlers read — see
// middleware/context.ts for why that is what makes them assignable.
export function createMediaActions(mediaType: ActiveMediaType) {
  const ui = MEDIA_TYPE_UI[mediaType]
  const provider = getCatalogProvider(mediaType)

  // The member and the item a :mediaItemId route is about, or null for an id
  // that names nothing.
  async function loadItem(context: MediaItemControllerContext) {
    const mediaItemId = parseIdParam(context.params.mediaItemId)
    if (mediaItemId == null) return null

    const db: Db = context.get(Database)
    const item = await getMediaItemDetail(db, mediaItemId)
    if (!item) return null

    const identity: User = context.get(Auth).identity
    return { identity, db, item }
  }

  return {
    async search(context: AuthedControllerContext) {
      const db: Db = context.get(Database)
      const auth = context.get(Auth)
      const identity: User = auth.identity

      const query = context.url.searchParams.get('q')?.trim() ?? ''
      const searched = query ? await searchAndImport(db, mediaType, query) : []
      const importedAt = Date.now()
      const found = mediaType === 'book' ? await withLoggedEditions(db, identity.id, searched) : searched

      const interactionsByItemId = await getUserInteractionsForItems(
        db,
        identity.id,
        found.map((item) => item.id),
      )
      const interactionsAt = Date.now()

      // Books only: Google Books answers with one result per printing, and the
      // other catalogs already id the work. After the interactions, so the edition
      // this person logged is the one kept — see data/catalog/editions.ts.
      const entries: SearchEntry<MediaItem>[] =
        mediaType === 'book'
          ? arrangeBookResults(found, (item) => {
              const metadata = parseMediaMetadata(item.metadata)
              return {
                ...bookCredit(item),
                hasCover: metadata.posterUrl != null,
                logged: interactionsByItemId.has(item.id),
                comic: metadata.tags.includes('graphic novel'),
                year: metadata.releaseYear,
              }
            })
          : found.map((result) => ({ kind: 'single', result }))

      // A series' issues with no collected edition among the results go under a
      // row for the series itself, so the series can be logged — see
      // data/catalog/series.ts. Its card is then an ordinary result with the
      // issues under it, exactly as under a volume.
      const results: SearchResult[] = await Promise.all(
        entries.map(async (entry) =>
          entry.kind === 'single'
            ? entry
            : { result: await upsertSeriesItem(db, entry.series, entry.issues), issues: entry.issues },
        ),
      )
      const seriesIds = results.flatMap((entry, index) =>
        entries[index].kind === 'issues' ? [entry.result.id] : [],
      )
      for (const [id, interaction] of await getUserInteractionsForItems(db, identity.id, seriesIds)) {
        interactionsByItemId.set(id, interaction)
      }

      // The cost after searchAndImport's own line, so the gap between that line and the
      // access log's total has a name. The render is what remains of the total.
      if (query) {
        searchLog.info(
          `${mediaType} ${JSON.stringify(query)} then interactions ${formatDuration(interactionsAt - importedAt)}, ` +
            `grouping ${formatDuration(Date.now() - interactionsAt)}`,
        )
      }

      return context.render(
        <MediaSearchPage
          mediaType={mediaType}
          mediaOrder={parseMediaOrder(identity.media_order)}
          query={query}
          results={results}
          initialVisible={SEARCH_INITIAL_VISIBLE}
          interactionsByItemId={interactionsByItemId}
          displayName={displayLabel(identity)}
        />,
      )
    },

    async suggest(context: AuthedControllerContext) {
      const query = context.url.searchParams.get('q')?.trim() ?? ''
      if (query.length < 2) return Response.json({ suggestions: [] })

      // Through the cache, not the provider: this fires while someone is still
      // typing, so it is the heaviest caller in the app and the one whose
      // answer the submitted search is about to want anyway.
      const answered = await suggestCatalog(mediaType, query)
      // One line per book, as on the results page (see search above).
      const results =
        mediaType === 'book'
          ? collapseEditions(answered, ({ title, creators, creator, posterUrl }) => ({
              title,
              creators: creators?.length ? creators : [creator ?? ''],
              hasCover: posterUrl != null,
              logged: false,
            }))
          : answered
      // Who made it, next to the year. A year alone does not separate two books with
      // the same name, and books are full of them: searching "Strata" offers one from
      // 1981 and one from 2011, and only the author says which is the Pratchett.
      const suggestions = results.slice(0, SUGGESTION_LIMIT).map((result) => ({
        key: result.externalId,
        label: result.title,
        sublabel: [result.releaseYear, result.creator].filter(Boolean).join(' · ') || undefined,
        imageUrl: result.posterUrl ?? undefined,
      }))

      return Response.json({ suggestions })
    },

    async import(context: AuthedControllerContext) {
      const externalId = context.url.searchParams.get('externalId')?.trim() ?? ''
      if (!externalId) return redirect(ui.hrefs.search(), 303)

      const result = await provider.getById(externalId)
      if (!result) return redirect(ui.hrefs.search(), 303)

      const db: Db = context.get(Database)
      const item = await upsertCatalogItem(db, mediaType, result, true)

      const from = context.url.searchParams.get(RETURN_TO_PARAM) || undefined
      const showHref = ui.hrefs.show(item.id)
      return redirect(from ? withReturnTo(showHref, from) : showHref, 303)
    },

    async show(context: MediaItemControllerContext) {
      const loaded = await loadItem(context)
      if (!loaded) return notFound()
      const { identity, db, item } = loaded
      const mediaItemId = item.id
      const from = context.url.searchParams.get(RETURN_TO_PARAM) || undefined
      const timeParam = context.url.searchParams.get('time') ?? undefined
      const openTime = timeParam === 'latest' ? timeParam : parseIdParam(timeParam)

      // The log's edit modal asking for one time through: just that, with
      // none of the page around it.
      if (context.headers.get('X-Remix-Target') === LOG_TIME_FRAME) {
        const interaction = await getUserInteractionForItem(db, identity.id, mediaItemId)
        if (!interaction) return notFound()
        return context.render(
          <LogTimePanel
            mediaType={mediaType}
            item={item}
            interaction={interaction}
            times={await listConsumptions(db, interaction)}
            selected={openTime}
            from={from}
          />,
        )
      }

      // Scheduled, not awaited: the credit line is all this fills in and the
      // page renders without it, so it lands on the next view rather than making
      // every first view wait on a remote round trip. Once per item for
      // everyone, since media_items rows are shared.
      const meta = parseMediaMetadata(item.metadata)
      if (meta.enrichedAt === null && item.external_source === provider.sourceName) {
        backfillCatalogDetail(db, mediaType, item)
      }

      // A country someone chose, else a guess from their browser's language.
      const region =
        parseWatchRegion(identity.watch_region) ??
        guessWatchRegion(context.request.headers.get('accept-language'))
      // A logged title shows no verdict, so it isn't read for one. Chained
      // off the interaction alone, which still leaves it running alongside the
      // watch-provider fetch, the slow part.
      const interactionRead = getUserInteractionForItem(db, identity.id, mediaItemId)
      const [interaction, availability, verdict, times] = await Promise.all([
        interactionRead,
        loadWatchProviders(item, region),
        interactionRead.then((found) => (found ? null : loadTasteVerdict(db, identity.id, item, mediaType))),
        interactionRead.then((found) => (found ? listConsumptions(db, found) : [])),
      ])
      const watch = availability && { region, providers: availability.providers }
      const tasteVerdict = interaction
        ? null
        : {
            verdict,
            order: parseMediaOrder(identity.media_order),
            error: context.url.searchParams.get('verdictError') || undefined,
            justAsked: context.url.searchParams.has('verdictAsked'),
          }

      return context.render(
        <MediaDetailPage
          mediaType={mediaType}
          item={item}
          interaction={interaction}
          times={times}
          openTime={openTime}
          from={from}
          displayName={displayLabel(identity)}
          canRematch={identity.is_admin}
          rematchError={context.url.searchParams.get('rematchError') || undefined}
          rematched={context.url.searchParams.get('rematched') === '1'}
          merged={context.url.searchParams.get('merged') === '1'}
          watch={watch}
          tasteVerdict={tasteVerdict}
        />,
      )
    },

    // Admin-only, and the check is here rather than only on the form: a
    // media_items row is shared by everyone who logged that work, so repointing
    // it rewrites — or, on a merge, deletes — an entry other people's logs hang
    // off. Correcting a bad match for yourself alone is what the import review
    // does (repointRow in data/imports/batches.ts), which stages the change
    // against your own rows and leaves the catalog alone.
    async rematch(context: MediaItemControllerContext) {
      const auth = context.get(Auth)
      if (!auth.identity.is_admin) return new Response('Forbidden', { status: 403 })

      const mediaItemId = parseIdParam(context.params.mediaItemId)
      if (mediaItemId == null) return notFound()

      const formData = context.get(FormData)
      const parsed = s.parseSafe(rematchSchema, formData)
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      const link = parsed.value.catalog_link
      // Never the raw field: it is untrusted, and this is redirected to.
      const returnTo = formReturnPath(formData) ?? ui.hrefs.show(mediaItemId)
      const separator = returnTo.includes('?') ? '&' : '?'

      const db: Db = context.get(Database)
      const externalId = provider.parseExternalId(link)
      const outcome = externalId
        ? await rematchCatalogItem(db, mediaType, mediaItemId, externalId)
        : { ok: false as const, error: provider.matchHint }

      if (!outcome.ok) {
        return redirect(`${returnTo}${separator}rematchError=${encodeURIComponent(outcome.error)}`, 303)
      }

      // A merge deletes the original, so `returnTo` is only valid when nothing
      // merged; otherwise land on the item everything merged into.
      const from = new URL(returnTo, context.url.origin).searchParams.get(RETURN_TO_PARAM)
      const successPath = ui.hrefs.show(outcome.item.id)
      const query = new URLSearchParams({ rematched: '1' })
      if (outcome.merged) query.set('merged', '1')
      if (from) query.set(RETURN_TO_PARAM, from)

      return redirect(`${successPath}?${query.toString()}`, 303)
    },

    // Answers by redirecting back to the detail page with ?verdictAsked=,
    // which shows the stored verdict; a refusal comes back as ?verdictError=. Only an error this
    // action words itself is shown: anything thrown is logged and the page says
    // something generic.
    async verdict(context: MediaItemControllerContext) {
      const loaded = await loadItem(context)
      if (!loaded) return notFound()
      const { identity, db, item } = loaded
      const mediaItemId = item.id

      const formData = context.get(FormData)
      const returnTo = formReturnPath(formData) ?? ui.hrefs.show(mediaItemId)
      const refuse = (message: string) => redirect(withSearchParams(returnTo, { verdictError: message }), 303)

      const parsed = s.parseSafe(verdictSchema, formData)
      if (!parsed.success) return new Response('Invalid request', { status: 400 })
      const sourceTypes = parsed.value.source
      if (sourceTypes.length === 0) return refuse('Pick at least one of your tastes to judge it by.')

      const missing = await findMembersMissingSourceLogs(db, [identity.id], sourceTypes)
      if (missing.length > 0) {
        const detail = describeMissingLogs(missing, identity.id)
        return refuse(`${capitalize(detail)} yet — untick it, or log a few first.`)
      }

      try {
        await askTasteVerdict(db, identity, item, mediaType, sourceTypes, async () => {
          const spent = spentAllowance(await getTasteVerdictAllowance(db, identity))
          if (spent) {
            throw new VerdictLimitReached(
              `You've asked about ${spent.limit} titles today — the next one frees up in ${spent.wait}.`,
            )
          }
          await recordTasteVerdict(db, identity.id)
        })
      } catch (error) {
        if (error instanceof VerdictLimitReached) return refuse(error.message)
        verdictLog.error(`${mediaType} ${mediaItemId} for user ${identity.id} failed`, error)
        return refuse("Couldn't get an answer just now. Try again in a minute.")
      }

      return redirect(withSearchParams(returnTo, { verdictAsked: '1' }), 303)
    },

    async log(context: MediaItemControllerContext) {
      const auth = context.get(Auth)
      const identity: User = auth.identity

      const mediaItemId = parseIdParam(context.params.mediaItemId)
      if (mediaItemId == null) return notFound()

      const formData = context.get(FormData)
      const log = parseLogForm(formData)
      if (!log) return new Response('Invalid log input', { status: 400 })

      const db: Db = context.get(Database)
      await logInteraction(db, identity.id, mediaItemId, {
        status: log.status,
        ...log.opinion,
        // Today, as the form starts, means now: logInteraction dates the
        // row's activity by it, and midnight would sort it under today's others.
        consumedAt: log.at == null || sameDay(log.at, Date.now()) ? undefined : log.at,
        // A person, at the keyboard. Recorded so an importer that later touches
        // this row can't mistake it for one of its own and take it back.
        source: INTERACTION_SOURCES.manual,
      })
      await checkTitleUnlocksQuietly(db, identity.id)

      return redirect(formReturnPath(formData) ?? ui.hrefs.search(), 303)
    },
  }
}
