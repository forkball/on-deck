import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { FEATURE_FLAG_KEYS, FEATURE_FLAGS } from '../../../data/featureFlags/catalog.ts'
import { EMPTY_FLAG_SUMMARY, type FlagSummary } from '../../../data/featureFlags/flags.ts'
import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Link } from '../../../ui/shared/form-controls.tsx'
import { adminRowNoteStyle, adminTableStyle } from '../admin-table.ts'

export interface AdminFlagsPageProps {
  summaries: Map<string, FlagSummary>
  displayName: string
}

// Every flag the code defines, with how far it is rolled out and how many
// members are switched on or off by hand. Each opens the page that changes it.
export function AdminFlagsPage(handle: Handle<AdminFlagsPageProps>) {
  return () => {
    const { summaries, displayName } = handle.props

    return (
      <Page heading="Feature flags" displayName={displayName}>
        <p mix={css({ margin: '0 0 8px', color: 'var(--soft)' })}>
          Flags are defined in code, in <code>app/data/featureFlags/catalog.ts</code>. A new one starts at 0%.
        </p>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th>Flag</th>
              <th class="count">Rollout</th>
              <th class="count">On by hand</th>
              <th class="count">Off by hand</th>
            </tr>
          </thead>
          <tbody>
            {FEATURE_FLAG_KEYS.map((key) => {
              const flag = FEATURE_FLAGS[key]
              const summary = summaries.get(key) ?? EMPTY_FLAG_SUMMARY
              return (
                <tr key={key}>
                  <td>
                    <Link href={routes.admin.flags.show.href({ flagKey: key })}>
                      <strong>{flag.name}</strong>
                    </Link>
                    <span mix={adminRowNoteStyle}>
                      <code>{key}</code>
                    </span>
                  </td>
                  <td class="count">{summary.rolloutPercent}%</td>
                  <td class="count">{summary.forcedOn}</td>
                  <td class="count">{summary.forcedOff}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Page>
    )
  }
}
