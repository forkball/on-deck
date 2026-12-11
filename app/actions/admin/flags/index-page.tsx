import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { FEATURE_FLAG_KEYS, flagDefinition, parseFeatureFlagKey } from '../../../data/featureFlags/catalog.ts'
import { EMPTY_FLAG_SUMMARY, type FlagSummary } from '../../../data/featureFlags/flags.ts'
import { retiresAt } from '../../../data/featureFlags/retirement.ts'
import { routes } from '../../../routes.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Link } from '../../../ui/shared/form-controls.tsx'
import { adminLeadStyle, adminRowNoteStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { DeleteForm } from '../delete-form.tsx'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

export interface AdminFlagsPageProps {
  summaries: Map<string, FlagSummary>
  outcome: OutcomeMessages
  displayName: string
}

const emptyStyle = css({ color: 'var(--muted)' })

// The header both tables share: a flag's counts read the same either side.
function CountHeaders() {
  return () => (
    <>
      <th class="count">Rollout</th>
      <th class="count">On by hand</th>
      <th class="count">Off by hand</th>
    </>
  )
}

function CountCells(handle: Handle<{ summary: FlagSummary }>) {
  return () => {
    const { summary } = handle.props
    return (
      <>
        <td class="count">{summary.rolloutPercent}%</td>
        <td class="count">{summary.forcedOn}</td>
        <td class="count">{summary.forcedOff}</td>
      </>
    )
  }
}

// Every flag the code defines, with how far it is rolled out and how many
// members are switched on or off by hand, each opening the page that changes
// it. Under them, the cleanup: state still stored for flags the code no longer
// defines, which nothing reads, each with the button that clears it.
export function AdminFlagsPage(handle: Handle<AdminFlagsPageProps>) {
  return () => {
    const { summaries, outcome, displayName } = handle.props
    const retired = [...summaries.keys()].filter((key) => parseFeatureFlagKey(key) === null).sort()

    return (
      <Page
        heading="Feature flags"
        displayName={displayName}
        back={{ href: routes.admin.index.href(), label: '← Admin' }}
      >
        <OutcomeToast outcome={outcome} />
        {FEATURE_FLAG_KEYS.length === 0 ? (
          <p mix={emptyStyle}>Nothing is behind a flag right now.</p>
        ) : (
          <table mix={adminTableStyle}>
            <thead>
              <tr>
                <th>Flag</th>
                <CountHeaders />
              </tr>
            </thead>
            <tbody>
              {FEATURE_FLAG_KEYS.map((key) => (
                <tr key={key}>
                  <td>
                    <Link href={routes.admin.flags.show.href({ flagKey: key })}>
                      <strong>{flagDefinition(key).name}</strong>
                    </Link>
                    <span mix={adminRowNoteStyle}>
                      <code>{key}</code>
                    </span>
                  </td>
                  <CountCells summary={summaries.get(key) ?? EMPTY_FLAG_SUMMARY} />
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {retired.length > 0 && (
          <section mix={adminSectionStyle}>
            <h2>Retired</h2>
            <p mix={adminLeadStyle}>
              Removed from the code, so nothing reads them. A deploy deletes each one a week after the code
              stopped defining it, rollout and everyone switched by hand; Clear deletes it now.
            </p>
            <table mix={adminTableStyle}>
              <thead>
                <tr>
                  <th>Flag</th>
                  <CountHeaders />
                  <th class="count">
                    <span class="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {retired.map((key) => {
                  const summary = summaries.get(key)!
                  return (
                    <tr key={key}>
                      <td>
                        <code>{key}</code>
                        <span mix={adminRowNoteStyle}>
                          Deleted by the first deploy after {formatDay(retiresAt(summary.lastDefinedAt!))}
                        </span>
                      </td>
                      <CountCells summary={summary} />
                      <td class="count">
                        <DeleteForm action={routes.admin.flags.purge.href({ flagKey: key })} label="Clear" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        )}
      </Page>
    )
  }
}
