import { css, type Handle } from 'remix/component'

import { PageRefresher } from '../../../browser/page-refresher.tsx'
import type { MediaType } from '../../../data/mediaItems.ts'
import type { PromptComparison } from '../../../data/schema.ts'
import { MAX_RUNNING } from '../../../data/promptComparison/comparisons.ts'
import { LEVERS, LEVER_KEYS, MAX_SETUPS } from '../../../data/promptComparison/levers.ts'
import type { Score } from '../../../data/promptComparison/outcome.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Button, CheckboxOption, ChoiceGroup, Link } from '../../../ui/shared/form-controls.tsx'
import { space } from '../../../ui/shared/spacing.ts'
import { adminFormStyle, adminLeadStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

import { comparisonName } from './comparison-name.ts'

const leverNotesStyle = css({
  margin: 0,
  fontSize: '13px',
  color: 'var(--soft)',
  '& div': { marginBottom: space[2] },
  '& dt': { fontWeight: 600 },
  '& dd': { margin: 0 },
})

export interface ComparisonIndexPageProps {
  comparisons: PromptComparison[]
  scores: Score[]
  order: readonly MediaType[]
  outcome: OutcomeMessages
  displayName: string
}

function stateOf({ status, answers }: PromptComparison): string {
  if (status === 'running') return 'Running'
  if (status === 'failed') return 'Failed'
  return answers ? 'Answered' : 'Ready to judge'
}

function Scoreboard(handle: Handle<{ scores: Score[] }>) {
  return () => (
    <section mix={adminSectionStyle}>
      <h2>What wins so far</h2>
      <p mix={adminLeadStyle}>
        Every comparison you have judged, added up by setup. A lead of a round or two can be chance, so repeat
        what looks good. Pairs of numbers are the setup’s, then today’s.
      </p>
      <div mix={css({ overflowX: 'auto' })}>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th>Setup</th>
              <th class="count">Best</th>
              <th class="count">Today’s best</th>
              <th class="count">Another best</th>
              <th class="count">Same</th>
              <th class="count">You’d try</th>
              <th class="count">Points off</th>
            </tr>
          </thead>
          <tbody>
            {handle.props.scores.map(({ kind, mediaType, levers, preferred, wanted, distance }) => (
              <tr key={`${kind}|${mediaType}|${levers}`}>
                <td>{comparisonName({ kind, levers, media_type: mediaType })}</td>
                <td class="count">{preferred.changed}</td>
                <td class="count">{preferred.today}</td>
                <td class="count">{preferred.other}</td>
                <td class="count">{preferred.same}</td>
                <td class="count">{kind === 'picks' ? `${wanted.changed} to ${wanted.today}` : '—'}</td>
                <td class="count">
                  {distance ? `${distance.changed.toFixed(1)} to ${distance.today.toFixed(1)}` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function ComparisonIndexPage(handle: Handle<ComparisonIndexPageProps>) {
  return () => {
    const { comparisons, scores, order, outcome, displayName } = handle.props
    return (
      <Page
        heading="Compare prompts"
        displayName={displayName}
        back={{ href: routes.admin.index.href(), label: '← Admin' }}
      >
        <OutcomeToast outcome={outcome} />
        <p mix={adminLeadStyle}>
          Asks Claude from your own log: the way the app does today, and again with each setup you choose. You
          judge them side by side without being told which is which. It can take a few minutes, and you can
          leave the page or start another.
        </p>

        {scores.length > 0 && <Scoreboard scores={scores} />}

        <section mix={adminSectionStyle}>
          <h2>New comparison</h2>
          <form method="post" action={routes.admin.compare.start.href()} mix={adminFormStyle}>
            <ChoiceGroup
              legend="Test what?"
              hint={`Each test on each log is a comparison of its own. Up to ${MAX_RUNNING} can run at once.`}
            >
              <CheckboxOption
                name="kind"
                value="picks"
                defaultChecked
                hint="Three rounds, a list from each setup. You say which is best and what you’d try."
              >
                Recommendations
              </CheckboxOption>
              <CheckboxOption
                name="kind"
                value="verdict"
                hint="Up to eight titles you have rated, an answer from each setup, measured against your ratings."
              >
                “Would you like it?”
              </CheckboxOption>
            </ChoiceGroup>
            {Array.from({ length: MAX_SETUPS }, (_, index) => (
              <ChoiceGroup
                key={index}
                legend={`Setup ${index + 1}`}
                layout="row"
                hint={
                  index === 0
                    ? 'Everything ticked here is tested together, against today’s.'
                    : 'Leave empty to skip it.'
                }
              >
                {LEVER_KEYS.map((lever) => (
                  <CheckboxOption key={lever} name={`setup-${index}`} value={lever}>
                    {LEVERS[lever].label}
                  </CheckboxOption>
                ))}
              </ChoiceGroup>
            ))}
            <dl mix={leverNotesStyle}>
              {LEVER_KEYS.map((lever) => (
                <div key={lever}>
                  <dt>{LEVERS[lever].label}</dt>
                  <dd>{LEVERS[lever].hint}</dd>
                </div>
              ))}
            </dl>
            <ChoiceGroup legend="Which logs?" layout="row">
              {order.map((type, index) => (
                <CheckboxOption key={type} name="mediaType" value={type} defaultChecked={index === 0}>
                  {mediaTypeUiFor(type).tabLabel}
                </CheckboxOption>
              ))}
            </ChoiceGroup>
            <div>
              <Button type="submit" variant="primary">
                Compare
              </Button>
            </div>
          </form>
        </section>

        {comparisons.length > 0 && (
          <section mix={adminSectionStyle}>
            <h2>Your comparisons</h2>
            {comparisons.some(({ status }) => status === 'running') && <PageRefresher everyMs={5000} />}
            <table mix={adminTableStyle}>
              <tbody>
                {comparisons.map((comparison) => (
                  <tr key={comparison.id}>
                    <td>
                      <Link href={routes.admin.compare.show.href({ comparisonId: String(comparison.id) })}>
                        {comparisonName(comparison)}, {formatDay(comparison.created_at)}
                      </Link>
                    </td>
                    <td class="count">{stateOf(comparison)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </Page>
    )
  }
}
