import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { ReviewRow, SectionKey } from '../../../../data/imports/review.ts'
import { Collapsible } from '../../../../ui/shared/collapsible.tsx'
import { Answer } from './answer.tsx'
import { BulkAccept, type DrawerSection } from './drawer.tsx'
import { NotFoundCard } from './not-found-card.tsx'
import { UncertainCard } from './uncertain-card.tsx'

// A section's answered rows, one line each, opening back into the card so the
// answer can be changed. Collapsed, at the top of the section.
export function AnsweredList(
  handle: Handle<{
    batchId: string
    section: SectionKey
    entries: ReviewRow[]
    pastParticiple: string
    // A finished section's accept, hidden from the drawer, so it can be unticked here.
    accepted?: DrawerSection['bulk']
  }>,
) {
  return () => {
    const { batchId, section, entries, pastParticiple, accepted } = handle.props
    if (entries.length === 0) return null

    return (
      <div mix={css({ margin: '0 0 10px', fontSize: '14px' })}>
        <Collapsible summary={<span mix={css({ color: 'var(--muted)' })}>{entries.length} answered</span>}>
          {accepted && (
            <div mix={css({ margin: '6px 0 2px' })}>
              <BulkAccept batchId={batchId} {...accepted} />
            </div>
          )}
          <ul mix={css({ listStyle: 'none', margin: '6px 0 0', padding: 0 })}>
            {entries.map((entry) => {
              const { row } = entry
              const dropped = row.state === 'skipped'
              return (
                <li key={row.id} mix={css({ borderBottom: '1px solid var(--rule-soft)' })}>
                  <details data-close-on-submit>
                    <summary
                      mix={css({
                        display: 'flex',
                        alignItems: 'baseline',
                        gap: '8px',
                        padding: '6px 0',
                        cursor: 'pointer',
                        listStyle: 'none',
                        '&::-webkit-details-marker': { display: 'none' },
                      })}
                    >
                      <span
                        aria-hidden="true"
                        mix={css({ width: '1em', color: dropped ? 'var(--muted)' : 'var(--success)' })}
                      >
                        {dropped ? '✕' : '✓'}
                      </span>
                      <span mix={css({ flex: '1 1 auto', minWidth: 0 })}>
                        <Answer entry={entry} />
                      </span>
                      <span class="linkish">Change</span>
                    </summary>
                    {section === 'not_found' ? (
                      <NotFoundCard batchId={batchId} row={row} />
                    ) : (
                      <UncertainCard batchId={batchId} entry={entry} pastParticiple={pastParticiple} />
                    )}
                  </details>
                </li>
              )
            })}
          </ul>
        </Collapsible>
      </div>
    )
  }
}
