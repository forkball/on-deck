import { css, type Handle, type RemixNode } from 'remix/component'

import { PageRefresher } from '../../../browser/page-refresher.tsx'
import type {
  ComparisonPick,
  ComparisonResult,
  PicksRound,
  VerdictRound,
} from '../../../data/promptComparison/compare.ts'
import {
  distanceFromRatings,
  preferredOf,
  wantedOf,
  type ComparisonAnswers,
} from '../../../data/promptComparison/outcome.ts'
import type { PromptComparison } from '../../../data/schema.ts'
import { TASTE_VERDICT_LABELS } from '../../../data/tasteVerdicts/prompt.ts'

import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { capitalize } from '../../../ui/shared/capitalize.ts'
import { card, CARD_HEADING } from '../../../ui/shared/card.ts'
import { Button, CheckboxOption, ChoiceGroup, RadioOption } from '../../../ui/shared/form-controls.tsx'
import { Poster } from '../../../ui/shared/poster.tsx'
import { space } from '../../../ui/shared/spacing.ts'
import { adminLeadStyle, adminRowNoteStyle, adminSectionStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'
import { comparisonName } from './comparison-name.ts'

const LISTS = ['A', 'B'] as const
type List = (typeof LISTS)[number]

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

function sideOf<Side>(round: { changed: Side; today: Side; changedIs: List }, list: List): Side {
  return round.changedIs === list ? round.changed : round.today
}

function titled({ title, year }: { title: string; year: number | null }): string {
  return year == null ? title : `${title} (${year})`
}

function VerdictRoundHead(handle: Handle<{ round: VerdictRound }>) {
  return () => {
    const { round } = handle.props
    return (
      <div mix={posterRowStyle}>
        <Poster src={round.posterUrl} size="card" alt={`${round.title} poster`} />
        <div>
          <h2 mix={css({ margin: 0 })}>{titled(round)}</h2>
          {round.rating == null ? 'You disliked it' : `You gave it ${round.rating}`}
        </div>
      </div>
    )
  }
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
function PicksBallot(handle: Handle<{ round: PicksRound; index: number; list: List }>) {
  return () => {
    const { round, index, list } = handle.props
    return (
      <ChoiceGroup legend={`List ${list}`} legendSize="subsection">
        {sideOf(round, list).map((pick, position) => (
          <div key={position} mix={posterRowStyle}>
            <Poster src={pick.details?.posterUrl ?? null} size="card" alt={`${pick.title} poster`} />
            <CheckboxOption
              name="wanted"
              value={`${index}:${list}:${position}`}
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

function VerdictText(handle: Handle<{ round: VerdictRound; list: List; heading: string }>) {
  return () => {
    const { round, list, heading } = handle.props
    const { verdict, reason } = sideOf(round, list)
    return (
      <>
        <h3>{heading}</h3>
        <p>
          <strong>{TASTE_VERDICT_LABELS[verdict]}</strong>
        </p>
        <p>{reason}</p>
      </>
    )
  }
}

// Every round, its two sides next to each other.
function Rounds(
  handle: Handle<{
    result: ComparisonResult
    side: (index: number, list: List) => RemixNode
    foot?: (index: number) => RemixNode
  }>,
) {
  return () => {
    const { result, side, foot } = handle.props
    return (
      <>
        {result.rounds.map((round, index) => (
          <section key={index} mix={adminSectionStyle}>
            {'rating' in round ? <VerdictRoundHead round={round} /> : <h2>Round {index + 1}</h2>}
            <div mix={listsStyle}>
              {LISTS.map((list) => (
                <div key={list} mix={cardStyle}>
                  {side(index, list)}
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

function Ballot(handle: Handle<{ comparisonId: number; result: ComparisonResult }>) {
  return () => {
    const { comparisonId, result } = handle.props
    const verdicts = result.kind === 'verdict'
    const noun = verdicts ? 'Answer' : 'List'
    return (
      <form method="post" action={routes.admin.compare.answer.href({ comparisonId: String(comparisonId) })}>
        <p mix={adminLeadStyle}>
          {verdicts
            ? 'For each title, say which answer is truer to you. '
            : 'Read each description, tick what you’d want to try, then say which list is better. '}
          Your choices are final: the next page says which was which.
        </p>
        <Rounds
          result={result}
          side={(index, list) =>
            result.kind === 'verdict' ? (
              <VerdictText round={result.rounds[index]} list={list} heading={`Answer ${list}`} />
            ) : (
              <PicksBallot round={result.rounds[index]} index={index} list={list} />
            )
          }
          foot={(index) => (
            <ChoiceGroup legend={`Better ${noun.toLowerCase()}`} layout="row">
              <RadioOption name={`better-${index}`} value="A" required>
                {noun} A
              </RadioOption>
              <RadioOption name={`better-${index}`} value="B" required>
                {noun} B
              </RadioOption>
              <RadioOption name={`better-${index}`} value="same" required>
                No difference
              </RadioOption>
            </ChoiceGroup>
          )}
        />
        <div mix={adminSectionStyle}>
          <Button type="submit" variant="primary">
            Finish and see which was which
          </Button>
        </div>
      </form>
    )
  }
}

function AddedList(handle: Handle<{ heading: string; lines: string[] }>) {
  return () => {
    const { heading, lines } = handle.props
    if (lines.length === 0) return null
    return (
      <div mix={cardStyle}>
        <h3>{heading}</h3>
        <ul>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    )
  }
}

function Reveal(handle: Handle<{ result: ComparisonResult; answers: ComparisonAnswers }>) {
  return () => {
    const { result, answers } = handle.props
    const preferred = preferredOf(result, answers)
    const wanted = wantedOf(result, answers)
    const added = result.added ?? []
    const distance = result.kind === 'verdict' ? distanceFromRatings(result.rounds) : null
    const named = (index: number, list: List) =>
      result.rounds[index].changedIs === list ? 'Changed' : 'Today’s'

    return (
      <>
        <div mix={cardStyle}>
          <h3>What you chose</h3>
          <ul>
            <li>
              Better: changed {preferred.changed}, today’s {preferred.today}, no difference {preferred.same}
            </li>
            {distance ? (
              <li>
                Points away from your ratings on average: changed {distance.changed.toFixed(1)}, today’s{' '}
                {distance.today.toFixed(1)}
                <span mix={adminRowNoteStyle}>
                  Lower is closer. A few titles is a small sample, so only a clear gap means much.
                </span>
              </li>
            ) : (
              <li>
                Titles you’d try: changed {wanted.changed}, today’s {wanted.today}
              </li>
            )}
          </ul>
        </div>

        {added.length > 0 && (
          <section mix={adminSectionStyle}>
            <h2>What was added</h2>
            {result.kind === 'verdict' && (
              <p mix={adminLeadStyle}>Each title was left out of this when it was the one asked about.</p>
            )}
            <div mix={listsStyle}>
              {added.map(({ heading, lines }) => (
                <AddedList key={heading} heading={heading} lines={lines} />
              ))}
            </div>
          </section>
        )}

        <Rounds
          result={result}
          side={(index, list) =>
            result.kind === 'verdict' ? (
              <VerdictText round={result.rounds[index]} list={list} heading={named(index, list)} />
            ) : (
              <>
                <h3>{named(index, list)}</h3>
                <ul>
                  {sideOf(result.rounds[index], list).map((pick, position) => (
                    <li key={position}>
                      {titled(pick)}
                      <span mix={adminRowNoteStyle}>{pick.reason}</span>
                    </li>
                  ))}
                </ul>
              </>
            )
          }
          foot={(index) =>
            result.kind === 'verdict' &&
            result.rounds[index].inCommon.length > 0 && (
              <p mix={adminRowNoteStyle}>
                In common with others you rated: {result.rounds[index].inCommon.join(', ')}
              </p>
            )
          }
        />
      </>
    )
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
        heading={comparisonName(comparison)}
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
            <p>This page updates itself. You can leave and come back.</p>
            <PageRefresher everyMs={5000} />
          </div>
        )}
        {comparison.status === 'failed' && <div mix={css(card({ tone: 'danger' }))}>{comparison.error}</div>}
        {result && !answers && <Ballot comparisonId={comparison.id} result={result} />}
        {result && answers && <Reveal result={result} answers={answers} />}
      </Page>
    )
  }
}
