import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { RankedEntry, RankingDetail } from '../../../data/rankings/rankings.ts'
import { verdictForScore } from '../../../data/rankings/scoring.ts'
import type { TasteVerdictKind } from '../../../data/tasteVerdicts/prompt.ts'
import { DEFAULT_MEDIA_TYPE, parseMediaType } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { backLinkFrom } from '../../../ui/back-link.ts'
import { formatDay } from '../../../ui/components/dates.ts'
import { MediaItemCard } from '../../../ui/components/media-item-card.tsx'
import { Page } from '../../../ui/components/page.tsx'
import { Badge } from '../../../ui/shared/badge.tsx'
import { joinWithAnd } from '../../../ui/shared/join-with-and.ts'
import { stackList } from '../../../ui/shared/stack.ts'
import { ModelProvided } from '../model-provided.tsx'

const MATCH_WORDS: Record<TasteVerdictKind, string> = {
  love: 'strong match',
  like: 'good match',
  mixed: 'could go either way',
  skip: 'poor match',
}

export interface RankingPageProps {
  ranking: RankingDetail
  viewerId: number
  displayName: string
  // Where this was opened from.
  from?: string
}

function Entry(
  handle: Handle<{ entry: RankedEntry; place: number; ranking: RankingDetail; viewerId: number }>,
) {
  return () => {
    const { entry, place, ranking, viewerId } = handle.props
    const labels = new Map(ranking.members.map((member) => [member.userId, member.label]))
    return (
      <MediaItemCard
        item={entry.item}
        mediaType={parseMediaType(entry.item.type) ?? DEFAULT_MEDIA_TYPE}
        interaction={entry.interaction}
        returnTo={routes.recommendations.rankings.show.href({ rankingId: String(ranking.id) })}
        lead={
          <span
            mix={css({
              flex: '0 0 auto',
              minWidth: '20px',
              fontFamily: 'var(--font-display)',
              fontSize: '24px',
              lineHeight: 1.1,
              textAlign: 'center',
              color: place === 1 ? 'var(--accent)' : 'var(--soft)',
            })}
          >
            {place}
          </span>
        }
      >
        <p mix={css({ margin: '8px 0 0' })}>
          <strong>{entry.score}</strong>
          <span mix={css({ color: 'var(--muted)', fontSize: '13px' })}>
            /100 · {MATCH_WORDS[verdictForScore(entry.score)]}
          </span>
        </p>
        {entry.memberScores.length > 1 && (
          <div mix={css({ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' })}>
            {entry.memberScores.map(({ userId, score }) => (
              <Badge key={userId}>
                {userId === viewerId ? 'You' : labels.get(userId)} {score}
              </Badge>
            ))}
          </div>
        )}
        <p mix={css({ margin: '8px 0 0', fontStyle: 'italic', color: 'var(--soft)' })}>
          <ModelProvided note="Written by the model from everyone's taste profiles, not a description from the catalogue.">
            {entry.reason}
          </ModelProvided>
        </p>
      </MediaItemCard>
    )
  }
}

export function RankingPage(handle: Handle<RankingPageProps>) {
  return () => {
    const { ranking, viewerId, displayName, from } = handle.props
    const others = ranking.members.filter((member) => member.userId !== viewerId)
    return (
      <Page
        heading={`Ranked for ${joinWithAnd(['you', ...others.map((member) => member.label)])}`}
        back={backLinkFrom(from ?? routes.recommendations.rankings.index.href())}
        displayName={displayName}
      >
        <p mix={css({ margin: 0, color: 'var(--soft)' })}>
          {formatDay(ranking.createdAt)}
          {others.length > 0 &&
            ' · Best for the whole group first. A title one of you would dislike drops down the list.'}
        </p>
        <ol mix={css({ ...stackList(4), marginTop: '24px' })}>
          {ranking.entries.map((entry, index) => (
            <Entry
              key={entry.item.id}
              entry={entry}
              place={index + 1}
              ranking={ranking}
              viewerId={viewerId}
            />
          ))}
        </ol>
      </Page>
    )
  }
}
