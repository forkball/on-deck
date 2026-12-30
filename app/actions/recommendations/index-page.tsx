import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { DailyRunAllowance } from '../../data/recommendations/dailyLimit.ts'
import { luckySpentMessage, type LuckyState } from '../../data/recommendations/lucky.ts'
import type { RecommendationRunSummary } from '../../data/recommendations/runs.ts'
import { MAX_LIST_ITEMS } from '../../data/rankings/scoring.ts'
import { luckyRecommendationsHref, routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { card, CARD_HEADING } from '../../ui/shared/card.ts'
import { Link } from '../../ui/shared/form-controls.tsx'
import { space } from '../../ui/shared/spacing.ts'
import { LUCKY_PICK_LABEL } from '../lucky-pick-card.tsx'
import { runsSpentMessage } from './runs-spent-notice.tsx'
import { RunsSection } from './runs-section.tsx'

export interface RecommendationsIndexPageProps {
  lucky: LuckyState
  dailyRuns: DailyRunAllowance
  // Of every media type: the page has no tabs to split them by.
  runsFromOthers: RecommendationRunSummary[]
  displayName: string
}

function luckyDetail(lucky: LuckyState): string {
  if (lucky.pick) return `Today's is ${lucky.pick.title}.`
  return lucky.available ? 'One pick a day, nothing to set.' : luckySpentMessage(lucky)
}

function Choice(handle: Handle<{ href: string; title: string; detail: string }>) {
  return () => {
    const { href, title, detail } = handle.props
    return (
      <li mix={css({ display: 'flex' })}>
        <Link
          href={href}
          variant="wrap"
          mix={css({
            ...card({ padding: 'roomy' }),
            flex: '1 1 auto',
            '&:hover': { background: 'var(--paper-tint)', borderColor: 'var(--accent)' },
          })}
        >
          <h2 mix={css({ ...CARD_HEADING, fontSize: '20px' })}>{title}</h2>
          <p mix={css({ margin: 0, color: 'var(--soft)' })}>{detail}</p>
        </Link>
      </li>
    )
  }
}

// Where every way to get a recommendation starts. Each has a page of its own,
// so none of them asks a question that only another one needs.
export function RecommendationsIndexPage(handle: Handle<RecommendationsIndexPageProps>) {
  return () => {
    const { lucky, dailyRuns, runsFromOthers, displayName } = handle.props
    const runsSpent = runsSpentMessage(dailyRuns)

    return (
      <Page title="Recommendations" heading="What are you after?" displayName={displayName}>
        <ul
          mix={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: space[4],
            listStyle: 'none',
            margin: 0,
            padding: 0,
          })}
        >
          <Choice
            href={routes.recommendations.shortlist.href()}
            title="Get a shortlist"
            detail={runsSpent ?? 'New picks from what you like, for you or a group.'}
          />
          <Choice href={luckyRecommendationsHref()} title={LUCKY_PICK_LABEL} detail={luckyDetail(lucky)} />
          <Choice
            href={routes.recommendations.rankings.index.href()}
            title="Rank a list"
            detail={runsSpent ?? `Up to ${MAX_LIST_ITEMS} titles you're choosing between, best match first.`}
          />
        </ul>

        {runsFromOthers.length > 0 && (
          <RunsSection
            title="From others"
            runs={runsFromOthers}
            returnTo={routes.recommendations.index.href()}
          />
        )}
      </Page>
    )
  }
}
