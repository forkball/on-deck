import { css, type Handle } from 'remix/component'

import { PageRefresher } from '../../../browser/page-refresher.tsx'
import type { MediaType } from '../../../data/mediaItems.ts'
import type { PromptComparison } from '../../../data/schema.ts'
import { LEVERS, LEVER_KEYS, MAX_SETUPS } from '../../../data/promptComparison/levers.ts'
import type { Score, Tally } from '../../../data/promptComparison/outcome.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Button, CheckboxOption, ChoiceGroup, Link } from '../../../ui/shared/form-controls.tsx'
import { adminFormStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

import { comparisonName } from './comparison-name.ts'

const setupGridStyle = css({
  '& th:not(:first-child), & td:not(:first-child)': { width: '56px', textAlign: 'center' },
  '& .choice': { display: 'flex', justifyContent: 'center' },
  // Named by aria-label, so the empty text would only push the box off centre.
  '& .choice-label span': { display: 'none' },
})

export interface ComparisonIndexPageProps {
  comparisons: PromptComparison[]
  scores: Score[]
  order: readonly MediaType[]
  outcome: OutcomeMessages
  displayName: string
}

function stateOf({ kind, status, answers }: PromptComparison): string {
  if (status === 'running') return 'Running'
  if (status === 'failed') return 'Failed'
  if (kind === 'verdict') return 'Scored'
  return answers ? 'Answered' : 'Ready to judge'
}

const versus = ({ changed, today }: Tally, digits = 0) =>
  `${changed.toFixed(digits)} vs ${today.toFixed(digits)}`

// Each cell is the setup's number, then today's.
function Scoreboard(handle: Handle<{ scores: Score[] }>) {
  return () => (
    <section mix={adminSectionStyle}>
      <h2>Setup vs today’s</h2>
      <div mix={css({ overflowX: 'auto' })}>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th />
              <th class="count">Rounds won</th>
              <th class="count">You’d try</th>
              <th class="count">Points off</th>
            </tr>
          </thead>
          <tbody>
            {handle.props.scores.map(({ kind, mediaType, levers, rounds, won, wanted, distance }) => (
              <tr key={`${kind}|${mediaType}|${levers}`}>
                <td>{comparisonName({ kind, levers, media_type: mediaType })}</td>
                <td class="count">
                  {versus(won)} of {rounds}
                </td>
                <td class="count">{wanted && versus(wanted)}</td>
                <td class="count">{distance && versus(distance, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// A row per thing to change and a column per setup, so each is named once.
function SetupGrid() {
  const setups = Array.from({ length: MAX_SETUPS }, (_, index) => index)
  return () => (
    <table mix={[adminTableStyle, setupGridStyle]}>
      <thead>
        <tr>
          <th>Setup</th>
          {setups.map((index) => (
            <th key={index}>{index + 1}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {LEVER_KEYS.map((lever) => (
          <tr key={lever}>
            <td>{LEVERS[lever]}</td>
            {setups.map((index) => (
              <td key={index}>
                <CheckboxOption
                  name={`setup-${index}`}
                  value={lever}
                  aria-label={`${LEVERS[lever]}, setup ${index + 1}`}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const hiddenLegend = (text: string) => <span class="visually-hidden">{text}</span>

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
        <form method="post" action={routes.admin.compare.start.href()} mix={adminFormStyle}>
          <ChoiceGroup legend={hiddenLegend('Test')} layout="row">
            <CheckboxOption name="kind" value="picks" defaultChecked>
              Recommendations
            </CheckboxOption>
            <CheckboxOption name="kind" value="verdict">
              “Would you like it?”
            </CheckboxOption>
          </ChoiceGroup>
          <ChoiceGroup legend={hiddenLegend('Logs')} layout="row">
            {order.map((type, index) => (
              <CheckboxOption key={type} name="mediaType" value={type} defaultChecked={index === 0}>
                {mediaTypeUiFor(type).tabLabel}
              </CheckboxOption>
            ))}
          </ChoiceGroup>
          <SetupGrid />
          <div>
            <Button type="submit" variant="primary">
              Compare
            </Button>
          </div>
        </form>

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

        {scores.length > 0 && <Scoreboard scores={scores} />}
      </Page>
    )
  }
}
