import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { GenerationParams, RecommendationRunDetail } from '../../data/recommendations/runs.ts'
import { describeParams } from '../../data/recommendations/describeParams.ts'
import { FILTER_LABELS } from '../../data/recommendations/generate.ts'
import { joinWithAnd } from '../../ui/shared/join-with-and.ts'
import { Toast } from '../../ui/components/toast.tsx'
import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { MediaItemCard } from '../../ui/components/media-item-card.tsx'
import { ModelProvided } from './model-provided.tsx'
import { UnconfirmedPickList } from './unconfirmed-pick.tsx'
import { DEFAULT_MEDIA_TYPE, mediaTypeUiFor, parseMediaType } from '../../mediaTypes.ts'
import { backLinkFrom } from '../../ui/back-link.ts'
import { formatDay } from '../../ui/components/dates.ts'

// The levers only a catalog record can answer. An unmatched pick answers decade
// and series itself, and generate.ts applied those to it.
const CATALOG_LEVERS = new Set(['genre', 'length', 'playerType', 'multiplayerType', 'platform'])

function uncheckedLevers(params: GenerationParams): string[] {
  return FILTER_LABELS.filter(
    ([key]) => CATALOG_LEVERS.has(key) && params[key as keyof GenerationParams] != null,
  ).map(([, label]) => label)
}

// The model's picks no catalog entry was found for, below the ones that were.
function UnmatchedSection(handle: Handle<{ run: RecommendationRunDetail }>) {
  return () => {
    const { run } = handle.props
    const picks = run.unmatched
    const alone = run.results.length === 0
    const one = picks.length === 1
    const ui = mediaTypeUiFor(run.mediaType)
    const levers = uncheckedLevers(run.params)

    return (
      <section mix={css({ marginTop: alone ? '24px' : '40px' })}>
        <h2>
          {alone ? 'Suggested' : 'Also suggested'}, but not found in {ui.catalogName}
        </h2>
        <p mix={css({ margin: '0 0 16px', fontSize: '13px', color: 'var(--muted)' })}>
          The model picked {one ? 'this' : 'these'}, but {ui.catalogName} has no entry we could match, so
          nothing has checked that {one ? 'it exists' : 'they exist'} or that the details are right.{' '}
          {one ? 'It' : 'They'} can't be logged from here.
          {levers.length > 0 &&
            ` Your ${joinWithAnd(levers)} ${levers.length === 1 ? 'filter' : 'filters'} couldn't be checked for ${one ? 'it' : 'them'} either.`}
        </p>
        <UnconfirmedPickList picks={picks} mediaType={run.mediaType} />
      </section>
    )
  }
}

export interface RecommendationRunPageProps {
  run: RecommendationRunDetail
  displayName: string
  prunedOldestRun?: boolean
  // Where this run was opened from, if it was opened from a list rather than
  // reached directly. Same contract as the media detail page's.
  from?: string
}

export function RecommendationRunPage(handle: Handle<RecommendationRunPageProps>) {
  return () => {
    const { run, displayName, prunedOldestRun, from } = handle.props
    const date = formatDay(run.createdAt)
    const forLabel = ['you', ...run.otherMemberLabels].join(', ')
    const paramLines = describeParams(run.params, run.mediaType)
    const backLink = backLinkFrom(from)

    return (
      <Page heading={run.name || `Recommendations for ${forLabel}`} back={backLink} displayName={displayName}>
        {prunedOldestRun && (
          <Toast message="You can keep up to 3 recommendation runs at a time, so your oldest one was removed." />
        )}
        <p mix={css({ color: 'var(--soft)' })}>
          {date}
          {run.name && ` — Recommendations for ${forLabel}`}
        </p>
        <p mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
          {paramLines.map((line, index) => (
            <span key={line.text}>
              {index > 0 && ' · '}
              {line.modelNote ? <ModelProvided note={line.modelNote}>{line.text}</ModelProvided> : line.text}
            </span>
          ))}
        </p>

        {run.results.length > 0 && (
          <ul
            mix={css({
              listStyle: 'none',
              margin: '24px 0 0',
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            })}
          >
            {run.results.map(({ item, reason, interaction }) => (
              <MediaItemCard
                key={item.id}
                item={item}
                mediaType={parseMediaType(item.type) ?? DEFAULT_MEDIA_TYPE}
                interaction={interaction}
                returnTo={routes.recommendations.show.href({ runId: String(run.id) })}
              >
                <p mix={css({ margin: '8px 0 0', fontStyle: 'italic', color: 'var(--soft)' })}>
                  <ModelProvided note="Written by the model from the taste profile this run was built on — not a description from the catalogue.">
                    {reason}
                  </ModelProvided>
                </p>
              </MediaItemCard>
            ))}
          </ul>
        )}

        {run.unmatched.length > 0 && <UnmatchedSection run={run} />}
      </Page>
    )
  }
}
