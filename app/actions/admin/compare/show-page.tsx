import { css, type Handle } from 'remix/component'

import { PageRefresher } from '../../../browser/page-refresher.tsx'
import type {
  ComparisonPick,
  ComparisonResult,
  ComparisonRound,
} from '../../../data/profileComparison/compare.ts'
import type { ComparisonAnswers } from '../../../data/profileComparison/comparisons.ts'
import type { ProfileComparison } from '../../../data/schema.ts'
import { mediaTypeUiFor } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { capitalize } from '../../../ui/shared/capitalize.ts'
import { card, CARD_HEADING } from '../../../ui/shared/card.ts'
import { Button, CheckboxOption, ChoiceGroup, RadioOption } from '../../../ui/shared/form-controls.tsx'
import { Collapsible } from '../../../ui/shared/collapsible.tsx'
import { Poster } from '../../../ui/shared/poster.tsx'
import { space } from '../../../ui/shared/spacing.ts'
import { adminLeadStyle, adminRowNoteStyle, adminSectionStyle } from '../admin-styles.ts'
import { OutcomeToast, type OutcomeMessages } from '../outcome.tsx'

const LISTS = ['A', 'B'] as const
type List = (typeof LISTS)[number]

const listsStyle = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
  gap: space[4],
  marginBottom: space[4],
})
const cardStyle = css({ ...card(), '& h3': CARD_HEADING, '& li': { marginBottom: space[2] } })

function picksOf(round: ComparisonRound, list: List) {
  return (round.newIs === list ? round.withSignals : round.today).picks
}

const pickRowStyle = css({
  display: 'grid',
  gridTemplateColumns: '60px minmax(0, 1fr)',
  gap: space[3],
  alignItems: 'start',
  marginBottom: space[3],
})

// Larger than a hint's usual size: here it is what the choice is made on.
const descriptionStyle = css({ fontSize: '14px', lineHeight: 1.45 })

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

function Ballot(handle: Handle<{ comparisonId: number; result: ComparisonResult }>) {
  return () => {
    const { comparisonId, result } = handle.props
    return (
      <form method="post" action={routes.admin.compare.answer.href({ comparisonId: String(comparisonId) })}>
        <p mix={adminLeadStyle}>
          Read each description, tick what you’d want to try, then say which list is better. Your answers are
          final: the next page says which list was which.
        </p>
        {result.rounds.map((round, index) => (
          <section key={index} mix={adminSectionStyle}>
            <h2>Round {index + 1}</h2>
            <div mix={listsStyle}>
              {LISTS.map((list) => (
                <div key={list} mix={cardStyle}>
                  <ChoiceGroup legend={`List ${list}`} legendSize="subsection">
                    {picksOf(round, list).map((pick, position) => (
                      <div key={position} mix={pickRowStyle}>
                        <Poster
                          src={pick.details?.posterUrl ?? null}
                          size="card"
                          alt={`${pick.title} poster`}
                        />
                        <CheckboxOption
                          name="wanted"
                          value={`${index}:${list}:${position}`}
                          hint={<PickDescription pick={pick} />}
                        >
                          <strong>{pick.title}</strong> ({pick.year})
                        </CheckboxOption>
                      </div>
                    ))}
                  </ChoiceGroup>
                </div>
              ))}
            </div>
            <ChoiceGroup legend="Better list" layout="row">
              <RadioOption name={`better-${index}`} value="A" required>
                List A
              </RadioOption>
              <RadioOption name={`better-${index}`} value="B" required>
                List B
              </RadioOption>
              <RadioOption name={`better-${index}`} value="same" required>
                No difference
              </RadioOption>
            </ChoiceGroup>
          </section>
        ))}
        <div mix={adminSectionStyle}>
          <Button type="submit" variant="primary">
            Finish and see which was which
          </Button>
        </div>
      </form>
    )
  }
}

function shared(value: number | null): string {
  return value == null ? 'n/a' : value.toFixed(1)
}

function Reveal(handle: Handle<{ result: ComparisonResult; answers: ComparisonAnswers }>) {
  return () => {
    const { result, answers } = handle.props
    const preferred = { new: 0, today: 0, same: 0 }
    const wanted = { new: 0, today: 0 }
    for (const [index, round] of result.rounds.entries()) {
      const choice = answers.better[index]
      preferred[choice === 'same' ? 'same' : choice === round.newIs ? 'new' : 'today']++
      for (const list of LISTS) {
        const ticked = answers.wanted.filter((key) => key.startsWith(`${index}:${list}:`)).length
        wanted[list === round.newIs ? 'new' : 'today'] += ticked
      }
    }
    const { betweenPrompts, withinToday, withinNew } = result.sharedTitles

    return (
      <>
        <div mix={cardStyle}>
          <h3>What you chose</h3>
          <ul>
            <li>
              Better list: with themes and people {preferred.new}, today’s {preferred.today}, no difference{' '}
              {preferred.same}
            </li>
            <li>
              Titles you’d try: with themes and people {wanted.new}, today’s {wanted.today}
            </li>
            <li>
              Titles two lists share on average: {shared(betweenPrompts)} between the two versions,{' '}
              {shared(withinToday)} between repeats of today’s, {shared(withinNew)} between repeats of the new
              one
              <span mix={adminRowNoteStyle}>
                If these are close, themes and people change little beyond Claude’s usual variation.
              </span>
            </li>
          </ul>
        </div>

        <section mix={adminSectionStyle}>
          <h2>What stood out</h2>
          <p mix={adminLeadStyle}>
            {result.tagged} of {result.entries} titles could be tagged.
          </p>
          <div mix={listsStyle}>
            {[
              { heading: 'Within each genre', lines: result.signals.within_genres ?? [] },
              { heading: 'Above your average', lines: result.signals.above_their_average },
              { heading: 'Below your average', lines: result.signals.below_their_average },
            ]
              .filter(({ lines }) => lines.length > 0)
              .map(({ heading, lines }) => (
                <div key={heading} mix={cardStyle}>
                  <h3>{heading}</h3>
                  <ul>
                    {lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </section>

        {result.tags && (
          <Collapsible summary="Tags on each title" heading boxed>
            <p mix={adminLeadStyle}>
              Claude chose these, partly from what it knows of each title, so some may be wrong.
            </p>
            <ul>
              {result.tags.map(({ title, tags }, index) => (
                <li key={index}>
                  {title}
                  <span mix={adminRowNoteStyle}>{tags.length > 0 ? tags.join(', ') : 'No tags'}</span>
                </li>
              ))}
            </ul>
          </Collapsible>
        )}

        {result.rounds.map((round, index) => (
          <section key={index} mix={adminSectionStyle}>
            <h2>Round {index + 1}</h2>
            <div mix={listsStyle}>
              {LISTS.map((list) => {
                const side = round.newIs === list ? round.withSignals : round.today
                return (
                  <div key={list} mix={cardStyle}>
                    <h3>
                      List {list}: {round.newIs === list ? 'with themes and people' : 'today’s'}
                    </h3>
                    <p>{side.summary}</p>
                    <ul>
                      {side.picks.map((pick, position) => (
                        <li key={position}>
                          {pick.title} ({pick.year})<span mix={adminRowNoteStyle}>{pick.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </>
    )
  }
}

export interface ComparisonPageProps {
  comparison: ProfileComparison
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
        heading={`Comparing ${mediaTypeUiFor(comparison.media_type).plural}`}
        displayName={displayName}
        back={{ href: routes.admin.compare.index.href(), label: '← Compare profiles' }}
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
