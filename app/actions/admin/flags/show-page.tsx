import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { flagDefinition, type FeatureFlagKey } from '../../../data/featureFlags/catalog.ts'
import type { FlagAssignment, FlagSummary } from '../../../data/featureFlags/flags.ts'
import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { Field } from '../../../ui/shared/field.tsx'
import { Button, ChoiceGroup, RadioOption, TextInput } from '../../../ui/shared/form-controls.tsx'
import { space } from '../../../ui/shared/spacing.ts'
import { adminFormStyle, adminLeadStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { DeleteForm } from '../delete-form.tsx'
import { MemberField } from '../member-field.tsx'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

export interface AdminFlagPageProps {
  flagKey: FeatureFlagKey
  summary: FlagSummary
  assignments: FlagAssignment[]
  outcome: OutcomeMessages
  displayName: string
}

// One flag: its rollout, and the members switched on or off by hand, which win
// over the rollout either way.
export function AdminFlagPage(handle: Handle<AdminFlagPageProps>) {
  return () => {
    const { flagKey, summary, assignments, outcome, displayName } = handle.props
    const flag = flagDefinition(flagKey)

    return (
      <Page
        heading={flag.name}
        displayName={displayName}
        back={{ href: routes.admin.flags.index.href(), label: '← All flags' }}
      >
        <OutcomeToast outcome={outcome} />
        <p mix={css({ margin: 0, color: 'var(--soft)' })}>{flag.description}</p>
        <p mix={css({ margin: `${space[2]} 0 0`, fontSize: '13px', color: 'var(--muted)' })}>
          Checked in code as <code>{flagKey}</code>.
        </p>

        <section mix={adminSectionStyle}>
          <h2>Rollout</h2>
          <form method="post" action={routes.admin.flags.rollout.href({ flagKey })} mix={adminFormStyle}>
            <Field
              label="Percentage of members"
              hint="Each member falls at a fixed point for this flag, so raising it only ever adds people, and lowering it back takes off the last ones added."
            >
              <TextInput
                name="percent"
                inputMode="numeric"
                pattern="[0-9]{1,3}"
                required
                defaultValue={String(summary.rolloutPercent)}
              />
            </Field>
            <div>
              <Button type="submit" variant="primary">
                Save rollout
              </Button>
            </div>
          </form>
        </section>

        <section mix={adminSectionStyle}>
          <h2>Switched by hand</h2>
          <p mix={adminLeadStyle}>
            A member switched on or off here has it that way whatever the rollout says.
          </p>
          <form method="post" action={routes.admin.flags.assign.href({ flagKey })} mix={adminFormStyle}>
            <MemberField />
            <ChoiceGroup legend="Switch them" legendSize="subsection" layout="row">
              <RadioOption name="enabled" value="on" defaultChecked>
                On
              </RadioOption>
              <RadioOption name="enabled" value="off">
                Off
              </RadioOption>
            </ChoiceGroup>
            <div>
              <Button type="submit">Switch</Button>
            </div>
          </form>

          {assignments.length === 0 ? (
            <p mix={css({ marginTop: space[6], color: 'var(--muted)' })}>
              Nobody yet — everyone has whatever the rollout gives them.
            </p>
          ) : (
            <table mix={[adminTableStyle, css({ marginTop: space[6] })]}>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Switched</th>
                  <th class="count">
                    <span class="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((assignment) => (
                  <tr key={assignment.userId}>
                    <td>{assignment.label}</td>
                    <td>{assignment.enabled ? 'On' : 'Off'}</td>
                    <td class="count">
                      <DeleteForm
                        action={routes.admin.flags.unassign.href({
                          flagKey,
                          userId: String(assignment.userId),
                        })}
                        label="Back to rollout"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </Page>
    )
  }
}
