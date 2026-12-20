import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { MediaItem, UserMediaInteraction } from '../../data/schema.ts'
import { parseMediaMetadata } from '../../data/mediaMetadata.ts'
import { statusLabel } from '../../interactionStatus.ts'
import { mediaTypeUiFor } from '../../mediaTypes.ts'
import { routes } from '../../routes.ts'
import { PlatformList } from './platform-list.tsx'
import { Rated } from './star-rating.tsx'
import { Link } from '../shared/form-controls.tsx'
import { card } from '../shared/card.ts'
import { Poster } from '../shared/poster.tsx'
import { timesThrough } from './consumption-times.tsx'
import { formatDay } from './dates.ts'

export interface WatchedListItemProps {
  interaction: UserMediaInteraction
  item: MediaItem | null
  detailHref: string
  actions?: RemixNode
  // Times through before the latest, which a finished row counts in its
  // status: "Watched 3 times".
  earlierCount?: number
  // Set when the row is someone else's log rather than the viewer's own — the
  // home page's feed of what people you follow have logged. One fact, because
  // it decides two things together: the status line becomes a sentence about a
  // person ("mona watched"), and the date drops its "Logged" prefix, a feed
  // being already a list of things that were logged.
  actor?: { id: number; label: string }
}

export function WatchedListItem(handle: Handle<WatchedListItemProps>) {
  return () => {
    const { interaction, item, detailHref, actions, actor, earlierCount = 0 } = handle.props
    const { posterUrl, platforms } = item
      ? parseMediaMetadata(item.metadata)
      : { posterUrl: null, platforms: [] }
    // Derived from the row's own item rather than threaded in: a logged
    // book must read "Read", not "Watched".
    const label = statusLabel(interaction.status, item?.type)
    const status =
      interaction.status === 'consumed' && earlierCount > 0 ? timesThrough(label, earlierCount + 1) : label
    const loggedDate = formatDay(interaction.updated_at)

    return (
      <li
        mix={css({
          display: 'flex',
          gap: '12px',
          ...card({
            padding: 'row',
            edge: item ? mediaTypeUiFor(item.type).hue : 'var(--rule)',
          }),
        })}
      >
        <Poster src={posterUrl} size="row" alt={`${item?.title ?? ''} poster`} href={detailHref} />
        <div
          mix={css({
            flex: '1 1 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
          })}
        >
          <div>
            <Link href={detailHref}>
              <strong>{item?.title ?? 'Unknown title'}</strong>
            </Link>
            <p mix={css({ margin: '4px 0 0' })}>
              {actor ? (
                <>
                  <Link href={routes.users.show.href({ userId: String(actor.id) })}>{actor.label}</Link>{' '}
                  {status.toLowerCase()}
                </>
              ) : (
                status
              )}
            </p>
            {/* Games only in practice — every other type carries no platforms,
                and the list renders nothing for an empty one. */}
            <PlatformList platforms={platforms} />
            {(interaction.rating != null || interaction.disliked) && (
              <p mix={css({ display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0 0' })}>
                <Rated values={interaction} showValue />
              </p>
            )}
            {interaction.notes && (
              <p mix={css({ margin: '4px 0 0', fontStyle: 'italic' })}>"{interaction.notes}"</p>
            )}
            <p mix={css({ margin: '4px 0 0', fontSize: '12px', color: 'var(--muted)' })}>
              {actor ? loggedDate : `Logged ${loggedDate}`}
            </p>
          </div>

          {actions}
        </div>
      </li>
    )
  }
}
