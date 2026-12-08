import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { redirect } from 'remix/response/redirect'
import type { Handle, RemixNode } from 'remix/component'

import { activeBatch, createBatch, type ParsedRow } from '../../data/imports/batches.ts'
import type { MediaType } from '../../data/mediaItems.ts'
import { memberFacingMessage } from '../../data/imports/importError.ts'
import { displayLabel } from '../../data/users.ts'
import { logger } from '../../log.ts'
import type { AuthedControllerContext } from '../../middleware/context.ts'
import { routes } from '../../routes.ts'

const log = logger('file-import')

// Uploading an export and staging it as a batch — the shape shared by
// import-movies (Letterboxd) and import-books (Goodreads). import-games stages
// its batch the same way but is not one of these: Steam is a linked account, so
// it has no file and no upload form.
//
// The pages are deliberately not shared. Their copy, their layout and what they
// tell you to export all differ per source; only the three props a controller
// fills in are common, which is what ImportPageProps names. A source needing
// more than those says so through `extraProps` rather than by widening
// ImportPageProps with fields the other page has no meaning for.
//
// Written out rather than inferred, like createMediaActions: createController
// derives action types from the concrete route map, and importBooks and
// importMovies are different generic instantiations, so a factory generic over
// the route map can't typecheck. These two controllers add nothing but
// requireAuth, which is exactly AuthedControllerContext.

export interface ImportPageProps {
  displayName: string
  error?: string
  // Set when an earlier upload is still waiting to be matched or reviewed.
  pendingHref?: string
}

export interface ParsedUpload {
  rows: ParsedRow[]
  // Reviews without ratings — the films written about rather than what was
  // watched. A source with no such distinction leaves this off, and the
  // redirect below then carries no marker.
  reviewsOnly?: boolean
}

export interface FileImportConfig<Extra extends object> {
  mediaType: MediaType
  // Recorded on the batch, so the review page can say where a row came from.
  source: string
  page: (handle: Handle<ImportPageProps & Extra>) => () => RemixNode
  // The form field the file arrives in.
  fieldName: string
  // Decoding belongs to the source: a Goodreads export is text, a Letterboxd
  // one is a zip that has to be read as bytes. Throw an ImportError for a file
  // that isn't the export — its message reaches the page. Anything else thrown
  // is logged and the page gets a generic line instead.
  parse: (file: File) => Promise<ParsedUpload>
  // Shown when the form arrives with no file, and when the file parsed but
  // held nothing importable. Both name the actual export, so they're per source.
  missingFileError: string
  emptyError: string
  // Anything the page needs that isn't common to every file import — the
  // Letterboxd page also carries a feed connection, which Goodreads has no
  // equivalent of. Read on both render paths so a failed upload doesn't draw
  // the page as though nothing were connected.
  extraProps?: (context: AuthedControllerContext) => Extra | Promise<Extra>
}

// Where a staged batch is sent to be looked at. `partial=reviews` is how the
// review page knows to say that only the written-about entries came across;
// a source that never sets reviewsOnly always lands on the bare href.
//
// Its own function because the staging write next to it needs a database, so
// this is the part of the redirect a test can hold still.
export function stagedBatchHref(batchId: string, reviewsOnly?: boolean): string {
  const href = routes.profile.imports.show.href({ batchId })
  return reviewsOnly ? `${href}?partial=reviews` : href
}

export function createFileImportActions<Extra extends object = Record<string, never>>(
  config: FileImportConfig<Extra>,
) {
  const { mediaType, source, fieldName, parse, missingFileError, emptyError } = config

  // Rendered through the common shape rather than `ImportPageProps & Extra`:
  // the JSX types wrap every component's props in `ExpandMixProp`, a
  // conditional type TypeScript cannot resolve while `Extra` is still generic.
  // Nothing is lost by asserting it here — the extra props are spread in below
  // and `FileImportConfig` typechecks them at the call site, where Extra is a
  // concrete type.
  const Page = config.page as (handle: Handle<ImportPageProps>) => () => RemixNode

  // Merged in one place because TypeScript won't narrow a generic spread on its
  // own: `Extra` could in principle redeclare a field of ImportPageProps, so the
  // combination is asserted here rather than at each render. The common props go
  // last, which is what settles it if a source ever does collide.
  async function props(
    context: AuthedControllerContext,
    common: ImportPageProps,
  ): Promise<ImportPageProps & Extra> {
    const extra = config.extraProps ? await config.extraProps(context) : ({} as Extra)
    return { ...extra, ...common } as ImportPageProps & Extra
  }

  async function fail(context: AuthedControllerContext, error: string): Promise<Response> {
    return context.render(
      <Page
        {...await props(context, {
          error,
          displayName: displayLabel(context.get(Auth).identity),
        })}
      />,
      { status: 400 },
    )
  }

  return {
    async index(context: AuthedControllerContext) {
      const auth = context.get(Auth)

      // An import someone is midway through outranks the upload form: starting
      // a second one would orphan the review they haven't finished.
      const pending = await activeBatch(context.get(Database), auth.identity.id, mediaType)

      return context.render(
        <Page
          {...await props(context, {
            displayName: displayLabel(auth.identity),
            pendingHref: pending ? routes.profile.imports.show.href({ batchId: pending.id }) : undefined,
          })}
        />,
      )
    },

    async upload(context: AuthedControllerContext) {
      const auth = context.get(Auth)
      const file = context.get(FormData).get(fieldName)

      if (!(file instanceof File) || file.size === 0) return await fail(context, missingFileError)

      const db = context.get(Database)

      // Only the parse is guarded: it is the step a bad file can fail. A
      // failure staging the batch below is the server's, not the file's, and
      // goes to the error handler like any other.
      let parsed: ParsedUpload
      try {
        parsed = await parse(file)
      } catch (error) {
        const message = memberFacingMessage(error)
        if (message === null) log.error(`${source} upload failed to parse`, error)
        return await fail(context, message ?? 'Something went wrong reading that file.')
      }

      const { rows, reviewsOnly } = parsed
      if (rows.length === 0) return await fail(context, emptyError)

      // The request ends here: matching a few hundred rows is tens of seconds
      // of catalog lookups, which a worker does while this redirect lands.
      const batchId = await createBatch(db, auth.identity.id, mediaType, source, rows)
      return redirect(stagedBatchHref(batchId, reviewsOnly), 303)
    },
  }
}
