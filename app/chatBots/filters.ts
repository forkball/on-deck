import { getCatalogProvider, type LengthBucket } from '../data/catalog/provider.ts'
import type { DecadeRelation, RecommendationFilters } from '../data/recommendations/picks.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, parseMediaTypes, type ActiveMediaType } from '../mediaTypes.ts'
import { capitalize } from '../ui/shared/capitalize.ts'
import {
  DECADE_RELATION_LABELS,
  DECADES,
  MULTIPLAYER_TYPE_LABELS,
  PLAYER_TYPE_LABELS,
  SERIES_TYPE_LABELS,
} from '../ui/shared/filter-labels.ts'
import type { ChatRunRequest } from './recommend.ts'

// The site form's filters, for `/recommend`: Discord's menus are built from
// this list and Telegram's words are read against it. The values come from the
// catalog provider, as the form's do.

export interface FilterOption {
  // Discord's name for it, so lowercase and without spaces.
  name: FilterName
  description: string
  choices: { label: string; value: string }[]
}

type FilterName =
  | 'genre'
  | 'decade'
  | 'relative_to_decade'
  | 'length'
  | 'player_type'
  | 'multiplayer_type'
  | 'platform'
  | 'series'
  | 'taste'

export type FilterValues = Partial<Record<FilterName, string>>

const labelled = (values: string[] = [], labels: Record<string, string> = {}) =>
  values.map((value) => ({ label: labels[value] ?? value, value }))

// Every combination of tastes, the medium's own first. A Discord option takes
// one value, and four types make few enough combinations to list.
function tasteChoices(mediaType: ActiveMediaType): FilterOption['choices'] {
  const combinations = ACTIVE_MEDIA_TYPES.reduce<ActiveMediaType[][]>(
    (sets, type) => [...sets, ...sets.map((set) => [...set, type])],
    [[]],
  ).filter((set) => set.length > 0)
  const rank = (set: ActiveMediaType[]) => (set.length === 1 && set[0] === mediaType ? 0 : set.length)
  return combinations
    .sort((a, b) => rank(a) - rank(b))
    .map((set) => ({
      label: set.map((type) => MEDIA_TYPE_UI[type].tabLabel).join(' + '),
      value: set.join(','),
    }))
}

export function filterOptions(mediaType: ActiveMediaType): FilterOption[] {
  const provider = getCatalogProvider(mediaType)
  const options: FilterOption[] = [
    {
      name: 'genre',
      description: 'Only this genre',
      choices: provider.genres.map((genre) => ({ label: capitalize(genre), value: genre })),
    },
    {
      name: 'decade',
      description: 'Only from this decade',
      choices: DECADES.map((decade) => ({ label: `${decade}s`, value: String(decade) })),
    },
    {
      name: 'relative_to_decade',
      description: 'Before, within or after the decade you picked',
      choices: Object.entries(DECADE_RELATION_LABELS).map(([value, label]) => ({ label, value })),
    },
    { name: 'length', description: 'Only this length', choices: provider.lengthOptions },
    {
      name: 'player_type',
      description: 'Singleplayer or multiplayer',
      choices: labelled(provider.playerTypes, PLAYER_TYPE_LABELS),
    },
    {
      name: 'multiplayer_type',
      description: 'Co-op or versus',
      choices: labelled(provider.multiplayerTypes, MULTIPLAYER_TYPE_LABELS),
    },
    { name: 'platform', description: 'Only on this platform', choices: labelled(provider.platforms) },
    {
      name: 'series',
      description: 'Part of a series or standalone',
      choices: labelled(provider.seriesTypes, SERIES_TYPE_LABELS),
    },
    {
      name: 'taste',
      description: 'Which of your tastes to base picks on',
      choices: tasteChoices(mediaType),
    },
  ]
  return options
    .filter(({ choices }) => choices.length > 0)
    .map((option) => ({ ...option, choices: option.choices.map(({ label, value }) => ({ label, value })) }))
}

// A value that isn't one of the medium's choices is dropped: Discord only ever
// sends one it was given.
export function chatRunRequest(
  mediaType: ActiveMediaType,
  given: FilterValues,
  force: boolean,
): ChatRunRequest {
  const chosen: FilterValues = {}
  for (const { name, choices } of filterOptions(mediaType)) {
    if (choices.some(({ value }) => value === given[name])) chosen[name] = given[name]
  }

  const filters: RecommendationFilters = {}
  if (chosen.genre) filters.genre = chosen.genre
  if (chosen.decade) {
    filters.decade = Number(chosen.decade)
    if (chosen.relative_to_decade) filters.decadeRelation = chosen.relative_to_decade as DecadeRelation
  }
  if (chosen.length) filters.length = chosen.length as LengthBucket
  if (chosen.player_type) filters.playerType = chosen.player_type
  if (chosen.multiplayer_type) filters.multiplayerType = chosen.multiplayer_type
  if (chosen.platform) filters.platform = chosen.platform
  if (chosen.series) filters.series = chosen.series

  const sourceTypes = parseMediaTypes((chosen.taste ?? mediaType).split(','))
  return { mediaType, filters, sourceTypes, force }
}
