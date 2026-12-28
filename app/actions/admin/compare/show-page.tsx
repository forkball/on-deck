import { css, type Handle, type RemixNode } from 'remix/component'

import { PageRefresher } from '../../../browser/page-refresher.tsx'
import type { ComparisonPick, ComparisonResult, PicksRound } from '../../../data/promptComparison/compare.ts'
import {
  alreadySeenOf,
  differentOf,
  LETTERS,
  preferredOf,
  sideAt,
  wantedOf,
  type ComparisonAnswers,
  type Letter,
} from '../../../data/promptComparison/outcome.ts'
import { leverLabels } from '../../../data/promptComparison/levers.ts'
import type { PromptComparison } from '../../../data/schema.ts'

import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { capitalize } from '../../../ui/shared/capitalize.ts'
import { card, CARD_HEADING } from '../../../ui/shared/card.ts'
import { Button, CheckboxOption, ChoiceGroup, RadioOption } from '../../../ui/shared/form-controls.tsx'
import { Poster } from '../../../ui/shared/poster.tsx'
import { space } from '../../../ui/shared/spacing.ts'
import { adminLeadStyle, adminRowNoteStyle, adminSectionStyle, adminTableStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'
import { comparisonSubject } from './comparison-name.ts'

const listsStyle = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
  gap: space[4],
  marginBottom: space[4],
})
const cardStyle = css({
  ...card(),
  '& h3': CARD_HEADING,
  '& li': { marginBottom: space[2] },
  '& p:last-child': { marginBottom: 0 },
})

const posterRowStyle = css({
  display: 'grid',
  gridTemplateColumns: '60px minmax(0, 1fr)',
  gap: space[3],
  alignItems: 'start',
  marginBottom: space[3],
})

// Larger than a hint's usual size: here it is what the choice is made on.
const descriptionStyle = css({ fontSize: '14px', lineHeight: 1.45 })

// Only for a letter the round has: see lettersOf.
function sideOf(round: PicksRound, letter: Letter): ComparisonPick[] {
  return round.sides[sideAt(round, letter)!]
}

const lettersOf = (round: PicksRound) => LETTERS.slice(0, round.sides.length)

function titled({ title, year }: { title: string; year: number }): string {
  return `${title} (${year})`
}

function PickDescription(handle: Handle<{ pick: ComparisonPick }>) {
  return () => {
    const { details } = handle.props.pick
    if (!details?.overview) return <>No description found.</>
    return (
      <div mix={descriptionStyle}>
        {details.genres.length > 0 && <div>{details.genres.map(capitalize).join(', ')}</div>}
        {details.overview}
      </div>
    )
  }
}

// The reasons are left out until the reveal, since naming a director would give
// away which list is which.
function PicksBallot(handle: Handle<{ round: PicksRound; index: number; letter: Letter }>) {
  return () => {
    const { round, index, letter } = handle.props
    return (
      <ChoiceGroup legend={`List ${letter}`} legendSize="subsection">
        {sideOf(round, letter).map((pick, position) => (
          <div key={position} mix={posterRowStyle}>
            <Poster src={pick.details?.posterUrl ?? null} size="card" alt={`${pick.title} poster`} />
            <CheckboxOption
              name="wanted"
              value={`${index}:${letter}:${position}`}
              hint={<PickDescription pick={pick} />}
            >
              <strong>{titled(pick)}</strong>
            </CheckboxOption>
          </div>
        ))}
      </ChoiceGroup>
    )
  }
}

// Every round, its sides next to each other.
function PicksRounds(
  handle: Handle<{
    rounds: PicksRound[]
    side: (index: number, letter: Letter) => RemixNode
    foot?: (index: number) => RemixNode
  }>,
) {
  return () => {
    const { rounds, side, foot } = handle.props
    return (
      <>
        {rounds.map((round, index) => (
          <section key={index} mix={adminSectionStyle}>
            <h2>Round {index + 1}</h2>
            <div mix={listsStyle}>
              {lettersOf(round).map((letter) => (
                <div key={letter} mix={cardStyle}>
                  {side(index, letter)}
                </div>
              ))}
            </div>
            {foot?.(index)}
          </section>
        ))}
      </>
    )
  }
}

function Ballot(handle: Handle<{ comparisonId: number; rounds: PicksRound[] }>) {
  return () => {
    const { comparisonId, rounds } = handle.props
    return (
      <form method="post" action={routes.admin.compare.answer.href({ comparisonId: String(comparisonId) })}>
        <p mix={adminLeadStyle}>Tick what you’d try, then pick the best list.</p>
        <PicksRounds
          rounds={rounds}
          side={(index, letter) => <PicksBallot round={rounds[index]} index={index} letter={letter} />}
          foot={(index) => (
            <ChoiceGroup legend="Best" layout="row">
              {lettersOf(rounds[index]).map((letter) => (
                <RadioOption key={letter} name={`better-${index}`} value={letter} required>
                  {letter}
                </RadioOption>
              ))}
              <RadioOption name={`better-${index}`} value="same" required>
                No difference
              </RadioOption>
            </ChoiceGroup>
          )}
        />
        <div mix={adminSectionStyle}>
          <Button type="submit" variant="primary">
            Finish
          </Button>
        </div>
      </form>
    )
  }
}

// A row per name, a number per column.
function NumbersTable(
  handle: Handle<{ columns: string[]; rows: { name: string; cells: (string | number)[] }[] }>,
) {
  return () => {
    const { columns, rows } = handle.props
    return (
      <div mix={css({ overflowX: 'auto' })}>
        <table mix={adminTableStyle}>
          <thead>
            <tr>
              <th />
              {columns.map((column) => (
                <th key={column} class="count">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, cells }) => (
              <tr key={name}>
                <td>{name}</td>
                {cells.map((cell, index) => (
                  <td key={index} class="count">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}

function PicksReveal(handle: Handle<{ names: string[]; rounds: PicksRound[]; answers: ComparisonAnswers }>) {
  return () => {
    const { names, rounds, answers } = handle.props
    const preferred = preferredOf(rounds, answers)
    const wanted = wantedOf(rounds, answers)
    const different = differentOf(rounds)
    const alreadySeen = alreadySeenOf(rounds)
    return (
      <>
        <NumbersTable
          columns={['Rounds won', 'You’d try', 'Different', 'Already seen']}
          rows={names.map((name, side) => ({
            name,
            cells: [preferred[side], wanted[side], different[side], alreadySeen[side]],
          }))}
        />
        <PicksRounds
          rounds={rounds}
          side={(index, letter) => (
            <>
              <h3>{names[sideAt(rounds[index], letter)!]}</h3>
              <ul>
                {sideOf(rounds[index], letter).map((pick, position) => (
                  <li key={position}>
                    {titled(pick)}
                    <span mix={adminRowNoteStyle}>{pick.reason}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        />
      </>
    )
  }
}

function Outcome(
  handle: Handle<{
    comparison: PromptComparison
    result: ComparisonResult
    answers: ComparisonAnswers | null
  }>,
) {
  return () => {
    const { comparison, result, answers } = handle.props
    if (!answers) return <Ballot comparisonId={comparison.id} rounds={result.rounds} />
    const names = ['Today’s', ...comparison.levers.split('|').map(leverLabels)]
    return <PicksReveal names={names} rounds={result.rounds} answers={answers} />
  }
}

export interface ComparisonPageProps {
  comparison: PromptComparison
  result: ComparisonResult | null
  answers: ComparisonAnswers | null
  outcome: OutcomeMessages
  displayName: string
}

export function ComparisonPage(handle: Handle<ComparisonPageProps>) {
  return () => {
    const { comparison, result, answers, outcome, displayName } = handle.props
    const running = comparison.status === 'running'
    return (
      <Page
        title="Compare prompts"
        heading={comparisonSubject(comparison.media_type)}
        displayName={displayName}
        back={{ href: routes.admin.compare.index.href(), label: '← Compare prompts' }}
        head={
          running ? (
            <noscript>
              <meta httpEquiv="refresh" content="5" />
            </noscript>
          ) : undefined
        }
      >
        <OutcomeToast outcome={outcome} />
        {running && (
          <div mix={cardStyle}>
            <h3>{comparison.progress}…</h3>
            <p>You can leave and come back.</p>
            <PageRefresher everyMs={5000} />
          </div>
        )}
        {comparison.status === 'failed' && <div mix={css(card({ tone: 'danger' }))}>{comparison.error}</div>}
        {result && <Outcome comparison={comparison} result={result} answers={answers} />}
      </Page>
    )
  }
}
