import type { Handle } from 'remix/component'

import type { MediaType } from '../../../data/mediaItems.ts'
import type { PromptComparison } from '../../../data/schema.ts'
import { LEVERS, LEVER_KEYS } from '../../../data/promptComparison/levers.ts'
import type { Score } from '../../../data/promptComparison/outcome.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Button, CheckboxOption, ChoiceGroup, Link, RadioOption } from '../../../ui/shared/form-controls.tsx'
import { adminFormStyle, adminLeadStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

import { comparisonName } from './comparison-name.ts'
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
        Every comparison you have judged, added up. A lead of a round or two can be chance, so repeat what
        looks good.
      </p>
      <table mix={adminTableStyle}>
        <thead>
          <tr>
            <th>Changed</th>
            <th class="count">Better</th>
            <th class="count">Worse</th>
            <th class="count">Same</th>
            <th class="count">You’d try</th>
          </tr>
        </thead>
        <tbody>
          {handle.props.scores.map(({ kind, mediaType, levers, preferred, wanted }) => (
            <tr key={`${kind}|${mediaType}|${levers}`}>
              <td>{comparisonName({ kind, levers, media_type: mediaType })}</td>
              <td class="count">{preferred.changed}</td>
              <td class="count">{preferred.today}</td>
              <td class="count">{preferred.same}</td>
              <td class="count">{kind === 'picks' ? `${wanted.changed} to ${wanted.today}` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
          Asks Claude twice from your own log: the way the app does today, and again with something changed.
          You judge the two without being told which is which. It can take a few minutes, and you can leave
          the page.
        </p>

        {scores.length > 0 && <Scoreboard scores={scores} />}

        <section mix={adminSectionStyle}>
          <h2>New comparison</h2>
          <form method="post" action={routes.admin.compare.start.href()} mix={adminFormStyle}>
            <ChoiceGroup legend="Test what?">
              <RadioOption
                name="kind"
                value="picks"
                defaultChecked
                hint="Three rounds of two lists. You say which is better and what you’d try."
              >
                Recommendations
              </RadioOption>
              <RadioOption
                name="kind"
                value="verdict"
                hint="Two answers about each of up to eight titles you have rated, measured against your ratings."
              >
                “Would you like it?”
              </RadioOption>
            </ChoiceGroup>
            <ChoiceGroup
              legend="Change what?"
              hint="Tick one to see what it does alone. Tick several to test them together."
            >
              {LEVER_KEYS.map((lever) => (
                <CheckboxOption key={lever} name="lever" value={lever} hint={LEVERS[lever].hint}>
                  {LEVERS[lever].label}
                </CheckboxOption>
              ))}
            </ChoiceGroup>
            <ChoiceGroup legend="Which log?" layout="row">
              {order.map((type, index) => (
                <RadioOption key={type} name="mediaType" value={type} defaultChecked={index === 0}>
                  {mediaTypeUiFor(type).tabLabel}
                </RadioOption>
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
