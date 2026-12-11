import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { PART_NAMES, titlesOfPart, type TitlePart } from '../../data/profileTitles/catalog.ts'
import type { CreditTallies } from '../../data/profileTitles/unlocks.ts'
import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { adminRowNoteStyle, adminTableStyle } from './admin-styles.ts'

export interface AdminCreditsPageProps {
  tallies: CreditTallies
  displayName: string
}

function percent(count: number, of: number): string {
  return of === 0 ? '0%' : `${Math.round((count / of) * 100)}%`
}

// One part's credits, in catalog order, each with how many members hold it and
// how many wear it.
function CreditTable(handle: Handle<{ part: TitlePart; tallies: CreditTallies }>) {
  return () => {
    const { part, tallies } = handle.props

    return (
      <>
        <h2>{PART_NAMES[part].many}</h2>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th>Credit</th>
              <th class="count">Members holding</th>
              <th class="count">Wearing</th>
            </tr>
          </thead>
          <tbody>
            {titlesOfPart(part).map((title) => {
              const held = tallies.held.get(title.key) ?? 0
              return (
                <tr key={title.key}>
                  <td>
                    <strong>{title.word}</strong>
                    <span mix={adminRowNoteStyle}>{title.requirement}</span>
                  </td>
                  <td class="count">
                    {held}{' '}
                    <span mix={css({ color: 'var(--muted)' })}>({percent(held, tallies.members)})</span>
                  </td>
                  <td class="count">{tallies.worn.get(title.key) ?? 0}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </>
    )
  }
}

// How the credits are spread across everyone, for admins. Counts only — no
// names — so nothing here gets round the privacy of a member's Titles tab.
export function AdminCreditsPage(handle: Handle<AdminCreditsPageProps>) {
  return () => {
    const { tallies, displayName } = handle.props

    return (
      <Page
        heading="Credits"
        displayName={displayName}
        back={{ href: routes.admin.index.href(), label: '← Admin' }}
      >
        <p mix={css({ margin: '0 0 8px', color: 'var(--soft)' })}>
          Across all {tallies.members} members. Percentages are of every member, so they only mean much once
          the backfill has run.
        </p>
        <CreditTable part="adjective" tallies={tallies} />
        <CreditTable part="noun" tallies={tallies} />
      </Page>
    )
  }
}
