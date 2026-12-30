import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { RankListForm, type ListedTitleOption } from '../../../browser/rank-list-form.tsx'
import type { FriendOption } from '../../../browser/friend-picker.tsx'
import type { DailyRunAllowance } from '../../../data/recommendations/dailyLimit.ts'
import { MAX_RANKINGS_PER_USER, type RankingSummary } from '../../../data/rankings/rankings.ts'
import { MAX_LIST_ITEMS, MIN_LIST_ITEMS } from '../../../data/rankings/scoring.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { backLinkFrom, withReturnTo } from '../../../ui/back-link.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { Page } from '../../../ui/components/page.tsx'
import { card } from '../../../ui/shared/card.ts'
import { Link } from '../../../ui/shared/form-controls.tsx'
import { joinWithAnd } from '../../../ui/shared/join-with-and.ts'
import { stackList } from '../../../ui/shared/stack.ts'
import { ErrorNotice, type ErrorLink } from '../error-notice.tsx'
import { runsLeftLabel } from '../runs-left-label.ts'

export interface RankingsPageProps {
  mediaOrder: ActiveMediaType[]
  friends: FriendOption[]
  viewerLoggedTypes: string[]
  dailyRuns: DailyRunAllowance
  rankings: RankingSummary[]
  displayName: string
  // A list that was refused, to start again from.
  items?: ListedTitleOption[]
  friendIds?: number[]
  error?: string
  errorLink?: ErrorLink
}

function PastRanking(handle: Handle<{ ranking: RankingSummary }>) {
  return () => {
    const { ranking } = handle.props
    const href = routes.recommendations.rankings.show.href({ rankingId: String(ranking.id) })
    const [first, ...rest] = ranking.titles
    return (
      <li mix={css(card({ padding: 'row' }))}>
        <Link href={withReturnTo(href, routes.recommendations.rankings.index.href())}>
          <strong>{first ?? 'A list'}</strong>
          {rest.length > 0 && ` over ${rest.length === 1 ? rest[0] : `${rest.length} others`}`}
        </Link>
        <div mix={css({ marginTop: '2px', fontSize: '13px', color: 'var(--muted)' })}>
          For {joinWithAnd(['you', ...ranking.otherMemberLabels])} · {formatDay(ranking.createdAt)}
        </div>
      </li>
    )
  }
}

export function RankingsPage(handle: Handle<RankingsPageProps>) {
  return () => {
    const { mediaOrder, rankings, dailyRuns, displayName, items, friendIds, error, errorLink } = handle.props
    return (
      <Page
        heading="Rank a list"
        displayName={displayName}
        back={backLinkFrom(routes.recommendations.index.href())}
      >
        <p mix={css({ margin: 0, color: 'var(--soft)' })}>
          Can't decide? List what you're choosing between, and see it in order of how well each one suits
          everyone.
        </p>
        {error && (
          <div mix={css({ marginTop: '16px' })}>
            <ErrorNotice error={error} link={errorLink} />
          </div>
        )}
        <RankListForm
          action={routes.recommendations.rankings.create.href()}
          mediaTypes={mediaOrder.map((type) => ({
            value: type,
            label: MEDIA_TYPE_UI[type].tabLabel,
            suggestHref: MEDIA_TYPE_UI[type].hrefs.suggest(),
            placeholder: MEDIA_TYPE_UI[type].searchPlaceholder,
          }))}
          friends={handle.props.friends}
          viewerLoggedTypes={handle.props.viewerLoggedTypes}
          findPeopleHref={routes.users.search.href()}
          minItems={MIN_LIST_ITEMS}
          maxItems={MAX_LIST_ITEMS}
          initialItems={items ?? []}
          initialFriendIds={friendIds ?? []}
          runsLeftLabel={runsLeftLabel(dailyRuns)}
        />
        {rankings.length > 0 && (
          <section mix={css({ marginTop: '40px' })}>
            <h2>Past lists</h2>
            <p mix={css({ margin: '0 0 16px', fontSize: '13px', color: 'var(--muted)' })}>
              Your last {MAX_RANKINGS_PER_USER} are kept.
            </p>
            <ul mix={css(stackList(3))}>
              {rankings.map((ranking) => (
                <PastRanking key={ranking.id} ranking={ranking} />
              ))}
            </ul>
          </section>
        )}
      </Page>
    )
  }
}
