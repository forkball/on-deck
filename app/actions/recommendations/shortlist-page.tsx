import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { GenerateRecommendationsForm } from '../../browser/generate-recommendations-form.tsx'
import { MediaTabLinks } from '../../ui/components/media-tab-links.tsx'
import type { DailyRunAllowance } from '../../data/recommendations/dailyLimit.ts'
import { MAX_RUNS_PER_USER, type RecommendationRunSummary } from '../../data/recommendations/runs.ts'
import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { RunsSpentNotice } from './runs-spent-notice.tsx'
import { RunsSection, UnconfirmedSection } from './runs-section.tsx'
import { backLinkFrom } from '../../ui/back-link.ts'
import type { FriendOption } from '../../browser/friend-picker.tsx'
import { ErrorNotice, type ErrorLink } from './error-notice.tsx'
import type { UnconfirmedRunDetail } from '../../data/recommendations/unconfirmed.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { Button, Link } from '../../ui/shared/form-controls.tsx'
import { card } from '../../ui/shared/card.ts'
import { formatDay } from '../../ui/components/dates.ts'

export interface ShortlistPageProps {
  runs: RecommendationRunSummary[]
  // Runs the catalog couldn't answer for, kept so an outage doesn't throw away
  // what the model said. Their own section, because they aren't runs: nothing in
  // them can be logged, rated or opened.
  unconfirmedRuns: UnconfirmedRunDetail[]
  friends: FriendOption[]
  viewerLoggedTypes: string[]
  mediaType: ActiveMediaType
  // The viewer's order for the media-type tabs (parseMediaOrder).
  mediaOrder: ActiveMediaType[]
  genres: string[]
  lengthOptions: { value: string; label: string }[]
  playerTypes: string[]
  multiplayerTypes: string[]
  // Games only — platform families, empty for every other type.
  platforms: string[]
  seriesTypes: string[]
  displayName: string
  dailyRuns: DailyRunAllowance
  error?: string
  errorLink?: ErrorLink
  // Set when the request matched an earlier run the user hasn't taken
  // anything from — see DuplicateNotice.
  duplicate?: {
    runId: number
    name: string | null
    createdAt: number
    // Name/value pairs that reproduce the blocked request verbatim.
    fields: [string, string][]
  }
}

// Shown when the same levers already produced a run whose picks are all still
// unlogged. Not a hard block — the button is right there.
function DuplicateNotice(handle: Handle<{ duplicate: NonNullable<ShortlistPageProps['duplicate']> }>) {
  return () => {
    const { duplicate } = handle.props
    const href = routes.recommendations.show.href({ runId: String(duplicate.runId) })

    return (
      <div
        mix={css({
          ...card(),
          marginBottom: '24px',
        })}
      >
        <p mix={css({ margin: '0 0 8px' })}>
          <strong>You already have a recommendation like this.</strong>
        </p>
        <p mix={css({ margin: '0 0 12px', color: 'var(--soft)' })}>
          Those exact settings produced <Link href={href}>{duplicate.name || 'an earlier run'}</Link> on{' '}
          {formatDay(duplicate.createdAt)}, and you haven't logged anything from it yet. Generating again will
          replace it with a different set of picks.
        </p>
        <form method="post" action={routes.recommendations.generate.href()}>
          {duplicate.fields.map(([name, value], index) => (
            <input key={`${name}-${index}`} type="hidden" name={name} value={value} />
          ))}
          <input type="hidden" name="force" value="1" />
          <Button type="submit">Generate a new one anyway</Button>
        </form>
      </div>
    )
  }
}

export function ShortlistPage(handle: Handle<ShortlistPageProps>) {
  return () => {
    const {
      runs,
      unconfirmedRuns,
      friends,
      viewerLoggedTypes,
      mediaType,
      mediaOrder,
      genres,
      lengthOptions,
      playerTypes,
      multiplayerTypes,
      platforms,
      seriesTypes,
      displayName,
      dailyRuns,
      error,
      errorLink,
      duplicate,
    } = handle.props
    const ui = MEDIA_TYPE_UI[mediaType]

    return (
      <Page
        heading="Get a shortlist"
        displayName={displayName}
        back={backLinkFrom(routes.recommendations.index.href())}
      >
        <MediaTabLinks
          current={mediaType}
          order={mediaOrder}
          hrefFor={(type) =>
            routes.recommendations.shortlist.href(null, { searchParams: { mediaType: type } })
          }
        />

        {duplicate && <DuplicateNotice duplicate={duplicate} />}

        {error ? <ErrorNotice error={error} link={errorLink} /> : <RunsSpentNotice dailyRuns={dailyRuns} />}

        <GenerateRecommendationsForm
          friends={friends}
          viewerLoggedTypes={viewerLoggedTypes}
          mediaType={mediaType}
          mediaTypeLabel={ui.attributive}
          sources={mediaOrder.map((type) => ({
            value: type,
            label: MEDIA_TYPE_UI[type].tabLabel,
          }))}
          genres={genres}
          lengthOptions={lengthOptions}
          playerTypes={playerTypes}
          multiplayerTypes={multiplayerTypes}
          platforms={platforms}
          seriesTypes={seriesTypes}
          generateHref={routes.recommendations.generate.href()}
          findPeopleHref={routes.users.search.href()}
        />

        {runs.length > 0 && (
          <RunsSection
            title="Past shortlists"
            caption={`The last ${MAX_RUNS_PER_USER} are kept.`}
            runs={runs}
            returnTo={routes.recommendations.shortlist.href(null, { searchParams: { mediaType } })}
          />
        )}

        {unconfirmedRuns.length > 0 && <UnconfirmedSection runs={unconfirmedRuns} />}
      </Page>
    )
  }
}
