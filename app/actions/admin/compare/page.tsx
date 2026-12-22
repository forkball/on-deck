import type { Handle } from 'remix/component'

import type { MediaType } from '../../../data/mediaItems.ts'
import type { ProfileComparison } from '../../../data/schema.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Button, ChoiceGroup, Link, RadioOption } from '../../../ui/shared/form-controls.tsx'
import { adminFormStyle, adminLeadStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

export interface ComparisonIndexPageProps {
  comparisons: ProfileComparison[]
  order: readonly MediaType[]
  outcome: OutcomeMessages
  displayName: string
}

function stateOf({ status, answers }: ProfileComparison): string {
  if (status === 'running') return 'Running'
  if (status === 'failed') return 'Failed'
  return answers ? 'Answered' : 'Ready to judge'
}

export function ComparisonIndexPage(handle: Handle<ComparisonIndexPageProps>) {
  return () => {
    const { comparisons, order, outcome, displayName } = handle.props
    return (
      <Page
        heading="Compare profiles"
        displayName={displayName}
        back={{ href: routes.admin.index.href(), label: '← Admin' }}
      >
        <OutcomeToast outcome={outcome} />
        <p mix={adminLeadStyle}>
          Makes picks from your own log twice: the way recommendations work today, and again with the themes
          and people you rate highest. You judge the lists without knowing which is which.
        </p>
        <form method="post" action={routes.admin.compare.start.href()} mix={adminFormStyle}>
          <ChoiceGroup
            legend="Which log?"
            hint="It takes a few minutes, and a large log means dozens of calls to Claude. You can leave the page."
          >
            {order.map((type, index) => (
              <RadioOption key={type} name="mediaType" value={type} defaultChecked={index === 0}>
                {mediaTypeUiFor(type).tabLabel}
              </RadioOption>
            ))}
          </ChoiceGroup>
          <div>
            <Button type="submit" variant="primary">
              Start
            </Button>
          </div>
        </form>

        {comparisons.length > 0 && (
          <section mix={adminSectionStyle}>
            <h2>Your comparisons</h2>
            <table mix={adminTableStyle}>
              <tbody>
                {comparisons.map((comparison) => (
                  <tr key={comparison.id}>
                    <td>
                      <Link href={routes.admin.compare.show.href({ comparisonId: String(comparison.id) })}>
                        {mediaTypeUiFor(comparison.media_type).tabLabel}, {formatDay(comparison.created_at)}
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
