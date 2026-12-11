import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { routes } from '../../../routes.ts'
import { LetterboxdImportForm } from '../../../browser/letterboxd-import-form.tsx'
import { Page } from '../../../ui/components/page.tsx'
import { Link } from '../../../ui/shared/form-controls.tsx'
import { card } from '../../../ui/shared/card.ts'

export interface LetterboxdImportPageProps {
  displayName: string
  error?: string
  // Set when an earlier upload is still waiting to be matched or reviewed.
  pendingHref?: string
}

// What explains why an upload is still worth doing alongside the feed: the
// feed can't reach back past ~50 films.
const BACKFILL_LEAD =
  'The feed only reaches your fifty most recent films, so your back catalogue comes as a file. '

export function LetterboxdImportPage(handle: Handle<LetterboxdImportPageProps>) {
  return () => {
    const { displayName, error, pendingHref } = handle.props

    return (
      <Page
        heading="Import from Letterboxd"
        displayName={displayName}
        back={{ href: routes.profile.import.href(), label: '← All imports' }}
      >
        {pendingHref && (
          <div
            mix={css({
              ...card({ padding: 'row', tone: 'notice' }),
              marginBottom: '18px',
              fontSize: '14px',
            })}
          >
            You have an import waiting. <Link href={pendingHref}>Pick it back up</Link> — uploading again
            starts over.
          </div>
        )}

        <p mix={css({ color: 'var(--soft)' })}>
          {BACKFILL_LEAD}
          Export your data from Letterboxd (Settings → Data → Export) and upload the <code>.zip</code>{' '}
          unopened — ratings and reviews both come across in one import.
        </p>

        <p mix={css({ fontSize: '13px', color: 'var(--muted)' })}>
          Letterboxd's app doesn't always deliver the export. If it doesn't arrive, export from letterboxd.com
          in a browser instead.
        </p>

        <LetterboxdImportForm
          uploadHref={routes.profile.importMovies.upload.href()}
          accept=".zip"
          error={error}
        />

        <p mix={css({ fontSize: '13px', color: 'var(--accent)' })}>
          Nothing is saved until you've seen what we matched.
        </p>

        <p mix={css({ fontSize: '13px', color: 'var(--muted)' })}>
          New films are handled separately:{' '}
          <Link href={routes.profile.edit.index.href()}>connect your Letterboxd account in settings</Link> and
          they arrive on their own.
        </p>
      </Page>
    )
  }
}
