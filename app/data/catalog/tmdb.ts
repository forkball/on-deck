import { timedRequest } from './requestTiming.ts'
import type { CastMember } from '../mediaMetadata.ts'

const TMDB_API_BASE = 'https://api.themoviedb.org/3'

const GENRE_ID_TO_NAME: Record<number, string> = {
  28: 'action',
  12: 'adventure',
  16: 'animation',
  35: 'comedy',
  80: 'crime',
  99: 'documentary',
  18: 'drama',
  10751: 'family',
  14: 'fantasy',
  36: 'history',
  27: 'horror',
  10402: 'music',
  9648: 'mystery',
  10749: 'romance',
  878: 'science fiction',
  10770: 'tv movie',
  53: 'thriller',
  10752: 'war',
  37: 'western',
}

export const MOVIE_GENRES: string[] = Object.values(GENRE_ID_TO_NAME).sort()

// TV genres are numbered differently on TMDB, and the ids that do overlap with
// the movie list do so by coincidence — hence a separate table.
const TV_GENRE_ID_TO_NAME: Record<number, string> = {
  10759: 'action & adventure',
  16: 'animation',
  35: 'comedy',
  80: 'crime',
  99: 'documentary',
  18: 'drama',
  10751: 'family',
  10762: 'kids',
  9648: 'mystery',
  10763: 'news',
  10764: 'reality',
  10765: 'sci-fi & fantasy',
  10766: 'soap',
  10767: 'talk',
  10768: 'war & politics',
  37: 'western',
}

export const TV_GENRES: string[] = Object.values(TV_GENRE_ID_TO_NAME).sort()

export interface TmdbSearchResult {
  externalId: string
  title: string
  releaseYear: number | null
  tags: string[]
  posterUrl: string | null
  popularity: number
  overview: string | null
  runtimeMinutes: number | null
  pageCount?: number | null
  // The edition's language, as the catalog codes it. Google Books only.
  language?: string | null
  playtimeHours?: number | null
  seasonCount?: number | null
  // The rest of a show's shape, from its detail lookup: how much of it there is,
  // whether more is coming, and who aired it.
  episodeCount?: number | null
  lastAirYear?: number | null
  showStatus?: string | null
  networks?: string[]
  creator?: string | null
  // Every name behind `creator`, which joins them. Kept as a list for the page to
  // count — "Directors" for the Wachowskis — while every other reader keeps
  // taking the one string. Movies and TV fill it.
  creators?: string[]
  // Top-billed first. Only a detail lookup fills it; search has no credits.
  cast?: CastMember[]
  tagline?: string | null
  // The item's page on its catalog, for a provider whose page can't be built from
  // externalId alone — see catalogPageFor. Only IGDB sets it.
  sourceUrl?: string | null
  // The series, franchise or collection a provider says this belongs to, when it
  // says. IGDB fills it from collections and franchises; TMDB has
  // belongs_to_collection on its detail record and doesn't yet; Google Books has
  // nothing to fill it with, which is why books ask the model — see seriesKeysFor.
  series?: string[]
  images?: string[] | null
  platforms?: string[] | null
  // Set only when a result's actual provenance differs from the provider
  // that produced it — currently just Google Books falling back to Open
  // Library on outage. searchAndImport uses this in place of the provider's
  // own sourceName when present, so a fallback hit isn't mistagged with an
  // id format that belongs to the primary provider instead.
  sourceOverride?: string
}

// Enough to say who is in it without the page turning into a credits roll.
const CAST_LIMIT = 5

// "2008-01-20" → 2008. Null for an empty or malformed date rather than NaN.
function yearOf(date: string | null | undefined): number | null {
  return date ? Number(date.slice(0, 4)) || null : null
}

// Named people, blanks dropped and each once — TMDB lists a writer-director
// under both jobs, and a show's co-creators in whatever order they were entered.
function namesOf(entries: { name?: string }[] | undefined): string[] {
  return [
    ...new Set((entries ?? []).map((entry) => entry.name).filter((name): name is string => Boolean(name))),
  ]
}

// Every name, not the first: a co-directed film or co-created show otherwise
// credits one and drops the rest. `creator` keeps them as the one string every
// other reader takes; `creators` is the list the page counts for its label.
function creditsFrom(names: string[]): { creator: string | null; creators: string[] } {
  return { creator: names.length > 0 ? names.join(', ') : null, creators: names }
}

// TMDB answers movies and shows in the same shape apart from these names, and
// numbers their genres differently. Everything that differs between the two
// lives here so each lookup below is written once.
const KINDS = {
  movie: {
    genres: GENRE_ID_TO_NAME,
    titleField: 'title',
    dateField: 'release_date',
    searchFailure: 'TMDB search failed',
    lookupFailure: 'TMDB movie lookup failed',
  },
  tv: {
    genres: TV_GENRE_ID_TO_NAME,
    titleField: 'name',
    dateField: 'first_air_date',
    searchFailure: 'TMDB TV search failed',
    lookupFailure: 'TMDB TV lookup failed',
  },
} as const

type TmdbKind = keyof typeof KINDS

// A GET against TMDB with the key added. Null for a 404 when the caller says
// that means "no such thing"; anything else not ok throws, with `failure` as
// the lead of the message.
async function tmdbGet<T>(
  path: string,
  params: Record<string, string>,
  failure: string,
  options: { signal?: AbortSignal; notFoundIsNull: true },
): Promise<T | null>
async function tmdbGet<T>(
  path: string,
  params: Record<string, string>,
  failure: string,
  options?: { signal?: AbortSignal },
): Promise<T>
async function tmdbGet<T>(
  path: string,
  params: Record<string, string>,
  failure: string,
  options: { signal?: AbortSignal; notFoundIsNull?: boolean } = {},
): Promise<T | null> {
  const apiKey = process.env.TMDB_API_KEY
  if (!apiKey) {
    throw new Error('TMDB_API_KEY is required')
  }

  const url = new URL(`${TMDB_API_BASE}${path}`)
  url.searchParams.set('api_key', apiKey)
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)

  const response = await timedRequest('TMDB', path, () => fetch(url, { signal: options.signal }))
  if (options.notFoundIsNull && response.status === 404) return null
  if (!response.ok) {
    throw new Error(`${failure}: ${response.status} ${await response.text()}`)
  }
  return (await response.json()) as T
}

// The title and date fields differ by kind (`title`/`release_date` against
// `name`/`first_air_date`); the rest of a record is common to both.
interface TmdbRecordBase {
  id: number
  poster_path: string | null
  popularity: number
  overview: string
  [field: string]: unknown
}

function titleAndYear(kind: TmdbKind, r: TmdbRecordBase) {
  const { titleField, dateField } = KINDS[kind]
  return {
    externalId: String(r.id),
    title: r[titleField] as string,
    releaseYear: yearOf(r[dateField] as string),
    posterUrl: r.poster_path ? `https://image.tmdb.org/t/p/w200${r.poster_path}` : null,
    popularity: r.popularity,
    overview: r.overview?.trim() || null,
  }
}

interface TmdbSearchResponse {
  results: (TmdbRecordBase & { genre_ids?: number[] })[]
}

async function searchKind(kind: TmdbKind, query: string): Promise<TmdbSearchResult[]> {
  const { genres, searchFailure } = KINDS[kind]
  const data = await tmdbGet<TmdbSearchResponse>(
    `/search/${kind}`,
    { query, include_adult: 'false' },
    searchFailure,
  )

  return data.results.map((r) => ({
    ...titleAndYear(kind, r),
    // TMDB occasionally omits genre_ids on sparse/placeholder entries.
    tags: (r.genre_ids ?? []).map((id) => genres[id]).filter((t): t is string => Boolean(t)),
    runtimeMinutes: null,
  }))
}

export function searchMovies(query: string): Promise<TmdbSearchResult[]> {
  return searchKind('movie', query)
}

export function searchTv(query: string): Promise<TmdbSearchResult[]> {
  return searchKind('tv', query)
}

// A detail lookup's common fields, over the record TMDB returns for either kind.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- T is the record shape the caller expects back from TMDB
async function getDetail<T extends TmdbRecordBase & { genres: { name: string }[] }>(
  kind: TmdbKind,
  externalId: string,
  appendToResponse: string,
): Promise<{ record: T; base: TmdbSearchResult } | null> {
  const record = await tmdbGet<T>(
    `/${kind}/${encodeURIComponent(externalId)}`,
    // The search endpoint has no credits at all, hence by-id only.
    { append_to_response: appendToResponse },
    KINDS[kind].lookupFailure,
    { notFoundIsNull: true },
  )
  if (!record) return null
  return {
    record,
    base: {
      ...titleAndYear(kind, record),
      tags: record.genres.map((g) => g.name.toLowerCase()),
      runtimeMinutes: null,
    },
  }
}

interface TmdbMovieDetailResponse extends TmdbRecordBase {
  genres: { id: number; name: string }[]
  runtime: number | null
  tagline?: string | null
  credits?: {
    // Already in billing order, which is the order worth showing.
    cast?: { name?: string; character?: string | null }[]
    crew?: { job?: string; name?: string }[]
  }
}

function movieCastOf(r: TmdbMovieDetailResponse): CastMember[] {
  return (r.credits?.cast ?? [])
    .filter((member): member is { name: string; character?: string | null } => Boolean(member.name))
    .slice(0, CAST_LIMIT)
    .map((member) => ({ name: member.name, character: member.character?.trim() || null }))
}

export async function getMovieById(externalId: string): Promise<TmdbSearchResult | null> {
  const found = await getDetail<TmdbMovieDetailResponse>('movie', externalId, 'credits')
  if (!found) return null
  const { record: r, base } = found

  return {
    ...base,
    runtimeMinutes: r.runtime ?? null,
    ...creditsFrom(namesOf(r.credits?.crew?.filter((member) => member.job === 'Director'))),
    cast: movieCastOf(r),
    tagline: r.tagline?.trim() || null,
  }
}

interface TmdbTvDetailResponse extends TmdbRecordBase {
  genres: { id: number; name: string }[]
  // Mostly empty on modern entries in favour of per-episode runtime, but still
  // present on older ones.
  episode_run_time: number[]
  last_episode_to_air: { runtime: number | null } | null
  created_by: { name?: string }[]
  number_of_seasons: number | null
  number_of_episodes?: number | null
  last_air_date?: string | null
  // "Returning Series", "Ended", "Canceled", "In Production", "Planned", "Pilot".
  status?: string | null
  tagline?: string | null
  networks?: { name?: string }[]
  // The whole run, where plain `credits` is only the latest season — which for a
  // long show leaves out the leads it started with.
  aggregate_credits?: {
    cast?: {
      name?: string
      total_episode_count?: number
      roles?: { character?: string | null; episode_count?: number }[]
    }[]
  }
}

// Most episodes first, which is what "main cast" means for a show: TMDB's own
// order here follows billing on whichever season was entered last. An actor who
// played several parts is credited with the one they played most.
function tvCastOf(r: TmdbTvDetailResponse): CastMember[] {
  return (r.aggregate_credits?.cast ?? [])
    .filter((member) => Boolean(member.name))
    .toSorted((a, b) => (b.total_episode_count ?? 0) - (a.total_episode_count ?? 0))
    .slice(0, CAST_LIMIT)
    .map((member) => {
      const role = (member.roles ?? []).toSorted((a, b) => (b.episode_count ?? 0) - (a.episode_count ?? 0))[0]
      return { name: member.name!, character: role?.character?.trim() || null }
    })
}

export async function getTvShowById(externalId: string): Promise<TmdbSearchResult | null> {
  const found = await getDetail<TmdbTvDetailResponse>('tv', externalId, 'aggregate_credits')
  if (!found) return null
  const { record: r, base } = found

  return {
    ...base,
    runtimeMinutes: r.episode_run_time[0] ?? r.last_episode_to_air?.runtime ?? null,
    seasonCount: r.number_of_seasons ?? null,
    episodeCount: r.number_of_episodes ?? null,
    lastAirYear: yearOf(r.last_air_date),
    showStatus: r.status?.trim() || null,
    networks: namesOf(r.networks),
    ...creditsFrom(namesOf(r.created_by)),
    cast: tvCastOf(r),
    tagline: r.tagline?.trim() || null,
  }
}

export function parseTmdbId(input: string, segment: 'movie' | 'tv'): string | null {
  const trimmed = input.trim()
  if (/^\d+$/.test(trimmed)) return trimmed

  const match = trimmed.match(new RegExp(`themoviedb\\.org/${segment}/(\\d+)`))
  return match ? match[1] : null
}

// One streaming service, as the "where to watch" list shows it.
export interface WatchProvider {
  name: string
  logoUrl: string | null
}

// One country's answer. Only what comes with a service or costs nothing — rent
// and buy are left to JustWatch, which the section links to (justWatchSearchUrl).
// TMDB's own per-country `link` isn't kept: it is a page on TMDB that only sends
// people on to JustWatch.
export interface RegionWatchProviders {
  stream: WatchProvider[]
  free: WatchProvider[]
  ads: WatchProvider[]
}

export type WatchProvidersByRegion = Record<string, RegionWatchProviders>

// Which of TMDB's two id spaces a row's external_id is in — movie 1396 and
// show 1396 are different works — or null for a row that isn't TMDB's.
export function tmdbKindOf(item: { type: string; external_source: string }): 'movie' | 'tv' | null {
  if (item.external_source !== 'tmdb') return null
  return item.type === 'movie' || item.type === 'tv' ? item.type : null
}

interface TmdbWatchProvider {
  provider_name?: string
  logo_path?: string | null
  display_priority?: number
}

interface TmdbWatchProvidersResponse {
  results?: Record<
    string,
    { flatrate?: TmdbWatchProvider[]; free?: TmdbWatchProvider[]; ads?: TmdbWatchProvider[] }
  >
}

// TMDB's own ordering, which puts the services people have most first.
function providersOf(entries: TmdbWatchProvider[] | undefined): WatchProvider[] {
  return (entries ?? [])
    .filter((entry): entry is TmdbWatchProvider & { provider_name: string } => Boolean(entry.provider_name))
    .toSorted((a, b) => (a.display_priority ?? Infinity) - (b.display_priority ?? Infinity))
    .map((entry) => ({
      name: entry.provider_name,
      logoUrl: entry.logo_path ? `https://image.tmdb.org/t/p/w92${entry.logo_path}` : null,
    }))
}

// Every country in one request, keyed by country code. Its own request rather
// than an append on the detail lookup: this goes stale and is refetched on a
// clock, and the detail record doesn't — see watchProviders.ts.
//
// Null for a title TMDB doesn't know; throws on anything else going wrong, so a
// failure is never stored as "available nowhere".
export async function getWatchProviders(
  kind: 'movie' | 'tv',
  externalId: string,
  signal?: AbortSignal,
): Promise<WatchProvidersByRegion | null> {
  const data = await tmdbGet<TmdbWatchProvidersResponse>(
    `/${kind}/${encodeURIComponent(externalId)}/watch/providers`,
    {},
    'TMDB watch providers lookup failed',
    { signal, notFoundIsNull: true },
  )
  if (!data) return null
  return Object.fromEntries(
    Object.entries(data.results ?? {}).map(([region, entry]) => [
      region,
      {
        stream: providersOf(entry.flatrate),
        free: providersOf(entry.free),
        ads: providersOf(entry.ads),
      },
    ]),
  )
}
