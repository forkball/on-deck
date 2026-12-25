import type { Handle } from 'remix/component'

import { PHASE_ORDER, type GenerationPhase } from '../../data/recommendations/jobs.ts'
import { EARLIER_DAYS, RECENT_DAYS } from '../../data/recommendations/metrics.ts'
import type { MetricsSummary } from '../../data/recommendations/metricsSummary.ts'
import { TARGET_COUNT, type PickDrops } from '../../data/recommendations/tally.ts'
import { duration } from '../../data/recommendations/timings.ts'
import type { ActiveMediaType } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { MediaTabLinks } from '../../ui/components/media-tab-links.tsx'
import { Page } from '../../ui/components/page.tsx'
import { adminLeadStyle, adminRowNoteStyle, adminSectionStyle, adminTableStyle } from './admin-styles.ts'
import { percent } from './percent.ts'

interface Row {
  label: string
  note?: string
  value: (summary: MetricsSummary) => string
}

const time = (ms: number | null | undefined) => (ms == null ? '–' : duration(ms))
const share = (count: number, of: number) => (of === 0 ? '–' : `${count} (${percent(count, of)})`)

const RUNS: Row[] = [
  { label: 'Finished', value: (s) => String(s.finished) },
  { label: 'Failed', value: (s) => String(s.failed) },
  {
    label: 'Catalogue down',
    note: 'Tries put back in the queue, then runs shown unconfirmed.',
    value: (s) => `${s.retried} / ${s.unconfirmed}`,
  },
]

const DELIVERED: Row[] = [
  {
    label: `Runs that showed all ${TARGET_COUNT}`,
    note: 'Lucky picks aren’t counted: they only ever show one.',
    value: (s) => share(s.delivered.full, s.delivered.runs),
  },
  {
    label: `All ${TARGET_COUNT}, every one confirmed`,
    note: 'Found in the catalogue and through every check.',
    value: (s) => share(s.fullConfirmed, s.delivered.runs),
  },
  {
    label: `All ${TARGET_COUNT}, with filters`,
    value: (s) => share(s.deliveredNarrowed.full, s.deliveredNarrowed.runs),
  },
  {
    label: `All ${TARGET_COUNT}, without filters`,
    value: (s) => share(s.deliveredOpen.full, s.deliveredOpen.runs),
  },
  { label: 'Typical number shown', value: (s) => String(s.typicalDelivered ?? '–') },
  {
    label: 'Runs with unconfirmed picks',
    note: 'Shown in places the confirmed ones left.',
    value: (s) => share(s.neededUnmatched, s.delivered.runs),
  },
]

const DROP_NAMES: Record<keyof PickDrops, string> = {
  unfound: 'Not in the catalogue',
  titleMismatch: 'Catalogue only had other titles',
  alreadyLogged: 'Already logged',
  duplicate: 'Same title twice',
  sameSeries: 'Same series as another pick',
  filtered: 'Wrong decade, platform, players or series',
  genre: 'Wrong genre',
  length: 'Wrong length',
  unverified: 'Reason didn’t fit the title',
}

const DROPS: Row[] = [
  { label: 'Picks asked for', value: (s) => String(s.requested) },
  ...(Object.keys(DROP_NAMES) as (keyof PickDrops)[]).map((key) => ({
    label: DROP_NAMES[key],
    value: (s: MetricsSummary) => share(s.dropped[key], s.requested),
  })),
]

const TIMES: Row[] = [
  { label: 'Typical run', note: 'Half are faster.', value: (s) => time(s.typicalMs) },
  { label: 'Slow run', note: 'Nine in ten are faster.', value: (s) => time(s.slowMs) },
  { label: 'Wait in the queue', value: (s) => time(s.queuedMs) },
]

const STAGE_NAMES: Record<GenerationPhase, string> = {
  profiles: 'Taste profiles',
  picks: 'Choosing picks',
  matching: 'Looking picks up',
  genres: 'Checking genres',
  lengths: 'Checking lengths',
  verifying: 'Checking matches',
  saving: 'Saving',
}

const STAGES: Row[] = PHASE_ORDER.map((phase) => ({
  label: STAGE_NAMES[phase],
  value: (s) => time(s.stages.get(phase)),
}))

const SAVINGS: Row[] = [
  {
    label: 'Runs that rewrote a profile',
    value: (s) => share(s.rewroteProfile, s.measured),
  },
  {
    label: 'Runs that skipped the match check',
    note: 'Every match was certain.',
    value: (s) => share(s.skippedCheck, s.checkable),
  },
  {
    label: 'Doubtful matches',
    note: 'Of every pick matched to a catalogue entry.',
    value: (s) => share(s.doubtful, s.matched),
  },
  {
    label: 'Doubtful matches turned down',
    note: 'Close to none: the check could go. Many: more matches should be checked.',
    value: (s) => share(s.rejected, s.doubtful),
  },
]

function MetricsTable(
  handle: Handle<{ heading: string; rows: Row[]; recent: MetricsSummary; earlier: MetricsSummary }>,
) {
  return () => {
    const { heading, rows, recent, earlier } = handle.props
    return (
      <section mix={adminSectionStyle}>
        <h2>{heading}</h2>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th />
              <th class="count">Last {RECENT_DAYS} days</th>
              <th class="count">{EARLIER_DAYS} before</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ label, note, value }) => (
              <tr key={label}>
                <td>
                  {label}
                  {note && <span mix={adminRowNoteStyle}>{note}</span>}
                </td>
                <td class="count">{value(recent)}</td>
                <td class="count">{value(earlier)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    )
  }
}

// How recommendation runs are going, across everyone. Counts and times only:
// nothing here says whose run it was or what was in it.
export function AdminMetricsPage(
  handle: Handle<{
    recent: MetricsSummary
    earlier: MetricsSummary
    // Null for every medium together.
    mediaType: ActiveMediaType | null
    mediaOrder: readonly ActiveMediaType[]
    displayName: string
  }>,
) {
  return () => {
    const { recent, earlier, mediaType, mediaOrder, displayName } = handle.props
    const both = { recent, earlier }

    return (
      <Page
        heading="Run metrics"
        displayName={displayName}
        back={{ href: routes.admin.index.href(), label: '← Admin' }}
      >
        <p mix={adminLeadStyle}>
          Every member’s recommendation runs. Runs from before this page existed are only the ones members
          still had saved, so earlier counts are low.
        </p>
        <MediaTabLinks
          current={mediaType ?? 'all'}
          allHref={routes.admin.metrics.href()}
          hrefFor={(type) => routes.admin.metrics.href({}, { searchParams: { type } })}
          order={mediaOrder}
        />
        <MetricsTable heading="Runs" rows={RUNS} {...both} />
        <MetricsTable heading="Picks delivered" rows={DELIVERED} {...both} />
        <MetricsTable heading="Why picks were dropped" rows={DROPS} {...both} />
        <MetricsTable heading="How long they take" rows={TIMES} {...both} />
        <MetricsTable heading="Typical time in each stage" rows={STAGES} {...both} />
        <MetricsTable heading="Calls to Claude" rows={SAVINGS} {...both} />
      </Page>
    )
  }
}
