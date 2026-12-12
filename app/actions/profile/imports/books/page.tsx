import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { routes } from '../../../../routes.ts'
import { LetterboxdImportForm } from '../../../../browser/letterboxd-import-form.tsx'
import { Page } from '../../../../ui/components/page.tsx'
import { Link } from '../../../../ui/shared/form-controls.tsx'

export interface GoodreadsImportPageProps {
  displayName: string
  error?: string
  pendingHref?: string
}

export function GoodreadsImportPage(handle: Handle<GoodreadsImportPageProps>) {
  return () => {
    const { displayName, error, pendingHref } = handle.props

    return (
      <Page
        heading="Import from Goodreads"
        displayName={displayName}
        back={{ href: routes.profile.import.href(), label: '← All imports' }}
      >
        {pendingHref && (
          <div mix={css({ fontSize: '14px', marginBottom: '12px' })}>
            You have an import waiting. <Link href={pendingHref}>Pick it back up</Link> — uploading again
            starts over.
          </div>
        )}

        <p mix={css({ color: 'var(--soft)' })}>
          Export your library from Goodreads (My Books → Import and export → Export Library) and upload the{' '}
          <code>goodreads_library_export.csv</code> it emails you. Your read, currently-reading and
          want-to-read shelves all come across, and so does anything you wrote in a review.
        </p>

        <LetterboxdImportForm
          uploadHref={routes.profile.importBooks.upload.href()}
          fieldName="library"
          error={error}
        />

        <p mix={css({ fontSize: '13px', color: 'var(--accent)' })}>
          Nothing is saved until you've seen what we matched.
        </p>
      </Page>
    )
  }
}
