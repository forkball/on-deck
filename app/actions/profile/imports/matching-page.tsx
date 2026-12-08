import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { ImportProgress } from '../../../browser/import-progress.tsx'
import { Page } from '../../../ui/components/page.tsx'
import { DiscardImport } from './discard-import.tsx'
import { card } from '../../../ui/shared/card.ts'

export interface ImportMatchingPageProps {
  displayName: string
  // The batch's plural noun ("movies", "games"), for the heading.
  noun: string
  total: number
  matched: number
  failed?: boolean
  error?: string
  progressHref: string
  reviewHref: string
  discardHref: string
}

export function ImportMatchingPage(handle: Handle<ImportMatchingPageProps>) {
  return () => {
    const { displayName, noun, total, matched, failed, error, progressHref, reviewHref, discardHref } =
      handle.props
    const percent = total === 0 ? 0 : Math.min(100, Math.round((matched / total) * 100))

    return (
      <Page
        title="Matching your import"
        heading={failed ? 'That import stopped' : `Matching your ${noun}`}
        displayName={displayName}
      >
        {failed ? (
          <>
            <p mix={css({ color: 'var(--danger)' })}>{error ?? 'Something went wrong while matching.'}</p>
            <p mix={css({ color: 'var(--soft)' })}>
              Nothing was written to your log — import again to start over.
            </p>
          </>
        ) : (
          <>
            <p mix={css({ color: 'var(--soft)' })}>Looking each row up in the catalog.</p>

            {/* Server-rendered at the count the page was requested with, so
                  this says something true before any script runs. */}
            <div
              mix={css({
                height: '14px',
                border: '1px solid var(--rule)',
                borderRadius: '999px',
                background: 'var(--paper-sunk)',
                overflow: 'hidden',
              })}
            >
              <div
                id="import-progress-bar"
                mix={css({
                  height: '100%',
                  background: 'var(--success-fill)',
                  borderRight: '1px solid var(--success-rule)',
                })}
                style={`width: ${percent}%`}
              />
            </div>
            <p
              id="import-progress-label"
              mix={css({ fontSize: '13px', color: 'var(--muted)', margin: '8px 0 18px' })}
            >
              {matched} of {total} rows
            </p>

            <div
              mix={css({
                ...card({ padding: 'row' }),
                fontSize: '14px',
                color: 'var(--soft)',
              })}
            >
              You can close this page. Matching finishes in the background, and the results wait for you on
              your profile until you review them.
            </div>

            <ImportProgress
              progressHref={progressHref}
              reviewHref={reviewHref}
              barId="import-progress-bar"
              labelId="import-progress-label"
            />
          </>
        )}
        <DiscardImport href={discardHref} label="Discard this import" cancelLabel="Keep waiting">
          Nothing has been added to your log. You can import again.
        </DiscardImport>
      </Page>
    )
  }
}
