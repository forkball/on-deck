import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { CatalogPage } from '../../data/catalog/links.ts'
import type { MediaMetadata } from '../../data/mediaMetadata.ts'
import type { ActiveMediaType } from '../../mediaTypes.ts'
import { card, CARD_HEADING } from '../shared/card.ts'
import { capitalize } from '../shared/capitalize.ts'
import { Link } from '../shared/form-controls.tsx'
import { PlatformList } from './platform-list.tsx'

export interface MediaFactsProps {
  mediaType: ActiveMediaType
  title: string
  metadata: MediaMetadata
  catalogPage: CatalogPage | null
}

// The year sits under a detail page's title rather than among these: after the
// title it is the first thing asked about a work.
//
// A detail page's facts as labelled tiles rather than lines joined by "·": every
// medium gets the same panel, and a fact a catalog didn't give is simply absent
// instead of leaving a line that reads differently from one type to the next.
export function MediaFacts(handle: Handle<MediaFactsProps>) {
  return () => {
    const { mediaType, title, metadata, catalogPage } = handle.props
    const facts = factsFor(mediaType, title, metadata)
    if (!hasMediaFacts(handle.props)) return <></>

    return (
      <section mix={css(card())}>
        <h2 mix={css(CARD_HEADING)}>Details</h2>
        {facts.length > 0 && (
          <dl
            mix={css({
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
              gap: '12px 16px',
              margin: '4px 0 0',
            })}
          >
            {facts.map((fact) => (
              <div key={fact.label} mix={css({ minWidth: 0, gridColumn: fact.wide ? '1 / -1' : undefined })}>
                <dt
                  mix={css({
                    fontSize: '12px',
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'var(--muted)',
                  })}
                >
                  {fact.label}
                </dt>
                <dd mix={css({ margin: '2px 0 0', color: 'var(--text)' })}>{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {catalogPage && (
          <p mix={css({ margin: facts.length > 0 ? '16px 0 0' : 0, fontSize: '14px' })}>
            <Link href={catalogPage.url} external tapArea>
              View on {catalogPage.name}
            </Link>
          </p>
        )}
      </section>
    )
  }
}

// Whether the panel has anything to show, for a page laying out its panels
// before it renders them.
export function hasMediaFacts({ mediaType, title, metadata, catalogPage }: MediaFactsProps): boolean {
  return catalogPage != null || factsFor(mediaType, title, metadata).length > 0
}

interface Fact {
  label: string
  value: RemixNode
  // Its own row: a list of chips reads badly squeezed into one tile.
  wide?: boolean
}

function factsFor(mediaType: ActiveMediaType, title: string, metadata: MediaMetadata): Fact[] {
  const {
    tagline,
    showStatus,
    tags,
    runtimeMinutes,
    pageCount,
    playtimeHours,
    seasonCount,
    episodeCount,
    networks,
    series,
    platforms,
  } = metadata
  // IGDB lists a game's collection and franchise separately, often under the
  // same name — and often the game's own, which says nothing on its own page.
  const seriesNames = [...new Set(series)].filter((name) => name.toLowerCase() !== title.toLowerCase())

  const candidates: (Fact | null)[] = [
    tagline ? { label: 'Tagline', value: tagline, wide: true } : null,
    // Only a movie's runtime is the length of the thing itself — a show's is one
    // episode — and pages and time-to-beat are only ever filled for books and games.
    text('Runtime', mediaType === 'movie' ? formatRuntime(runtimeMinutes) : null),
    text('Pages', positive(pageCount)),
    text('Time to beat', formatPlaytime(playtimeHours)),
    text('Seasons', positive(seasonCount)),
    text('Episodes', positive(episodeCount)),
    text(networks.length > 1 ? 'Networks' : 'Network', networks.join(', ')),
    text('Status', showStatus && (SHOW_STATUS_LABELS[showStatus] ?? showStatus)),
    text('Series', seriesNames.join(' / ')),
    text(tags.length > 1 ? 'Genres' : 'Genre', tags.map(capitalize).join(', ')),
    platforms.length > 0
      ? { label: 'Platforms', value: <PlatformList platforms={platforms} />, wide: true }
      : null,
  ]
  return candidates.filter((fact): fact is Fact => fact != null)
}

function text(label: string, value: string | null | undefined): Fact | null {
  return value ? { label, value } : null
}

function positive(count: number | null): string | null {
  return count && count > 0 ? String(count) : null
}

// "2h 16m", or "45m" under an hour. Null when there is nothing to say — TMDB
// answers 0 for a film it has no runtime for, which is not a runtime.
function formatRuntime(minutes: number | null): string | null {
  if (!minutes || minutes <= 0) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest}m`
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
}

// TMDB's status, said the way someone deciding whether to start a show asks it.
// Anything it adds later is shown as it comes.
const SHOW_STATUS_LABELS: Record<string, string> = {
  'Returning Series': 'Still airing',
  'In Production': 'In production',
  Ended: 'Ended',
  Canceled: 'Canceled',
  Planned: 'Announced',
  Pilot: 'Pilot',
}

// "2008–2013" for a run that is over, "2019–" for one that isn't, and the one
// year when that is all there is to say — which is every medium but TV, since
// only a show has a status. Open-ended only on TMDB's say-so: a show with no
// status and an old last air date is not "still going".
export function releaseYears({ releaseYear, lastAirYear, showStatus }: MediaMetadata): string | null {
  return yearSpan(releaseYear, lastAirYear, showStatus)
}

function yearSpan(first: number | null, last: number | null, status: string | null): string | null {
  if (!first) return null
  if (status === 'Returning Series' || status === 'In Production') return `${first}–`
  if ((status === 'Ended' || status === 'Canceled') && last && last > first) return `${first}–${last}`
  return String(first)
}

// IGDB's time-to-beat, which is an average: "About 52 hours", or "Under an
// hour" for the rare game that short.
function formatPlaytime(hours: number | null): string | null {
  if (!hours || hours <= 0) return null
  if (hours < 1) return 'Under an hour'
  const rounded = Math.round(hours)
  return `About ${rounded} hour${rounded === 1 ? '' : 's'}`
}
