import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { LuckyState } from '../../data/recommendations/lucky.ts'
import { routes } from '../../routes.ts'
import { backLinkFrom } from '../../ui/back-link.ts'
import { MAX_LUCKY_RUNS_PER_USER, type RecommendationRunSummary } from '../../data/recommendations/runs.ts'
import type { UnconfirmedRunDetail } from '../../data/recommendations/unconfirmed.ts'
import { RunsSection, UnconfirmedSection } from './runs-section.tsx'
import { Page } from '../../ui/components/page.tsx'
import { ErrorNotice, type ErrorLink } from './error-notice.tsx'
import { MediaTabLinks } from '../../ui/components/media-tab-links.tsx'
import { DrawLuckyForm } from '../../browser/draw-lucky-form.tsx'
import type { FriendOption } from '../../browser/friend-picker.tsx'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { LUCKY_PICK_LABEL, LuckyDrawSpent, LuckyPickCard } from '../lucky-pick-card.tsx'

export interface LuckyPickPageProps {
  friends: FriendOption[]
  viewerLoggedTypes: string[]
  mediaType: ActiveMediaType
  // The viewer's order for the media-type tabs (parseMediaOrder).
  mediaOrder: ActiveMediaType[]
  lucky: LuckyState
  // Past draws, and the ones the catalog couldn't confirm.
  runs: RecommendationRunSummary[]
  unconfirmedRuns: UnconfirmedRunDetail[]
  displayName: string
  findPeopleHref: string
  error?: string
  errorLink?: ErrorLink
}

export function LuckyPickPage(handle: Handle<LuckyPickPageProps>) {
  return () => {
    const {
      friends,
      viewerLoggedTypes,
      mediaType,
      mediaOrder,
      lucky,
      runs,
      unconfirmedRuns,
      displayName,
      findPeopleHref,
      error,
      errorLink,
    } = handle.props
    const ui = MEDIA_TYPE_UI[mediaType]
    const here = routes.recommendations.luckyPage.href(null, { searchParams: { mediaType } })

    return (
      <Page
        heading={LUCKY_PICK_LABEL}
        displayName={displayName}
        back={backLinkFrom(routes.recommendations.index.href())}
      >
        <MediaTabLinks
          current={mediaType}
          order={mediaOrder}
          hrefFor={(type) =>
            routes.recommendations.luckyPage.href(null, { searchParams: { mediaType: type } })
          }
        />

        {error && <ErrorNotice error={error} link={errorLink} />}

        {lucky.pick && <LuckyPickCard pick={lucky.pick} returnTo={here} showLabel={false} />}

        {/* An admin's draws aren't capped, so theirs shows under today's pick. */}
        {lucky.available ? (
          <div mix={css({ marginTop: lucky.pick ? '20px' : 0 })}>
            <DrawLuckyForm
              friends={friends}
              viewerLoggedTypes={viewerLoggedTypes}
              mediaType={mediaType}
              pluralNoun={ui.plural}
              drawHref={routes.recommendations.lucky.href()}
              findPeopleHref={findPeopleHref}
            />
          </div>
        ) : (
          !lucky.pick && <LuckyDrawSpent lucky={lucky} />
        )}

        {runs.length > 0 && (
          <RunsSection
            title="Past lucky picks"
            caption={`The last ${MAX_LUCKY_RUNS_PER_USER} are kept.`}
            runs={runs}
            returnTo={here}
          />
        )}

        {unconfirmedRuns.length > 0 && <UnconfirmedSection runs={unconfirmedRuns} />}
      </Page>
    )
  }
}
