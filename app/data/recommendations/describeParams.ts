import { mediaTypeUiFor } from '../../mediaTypes.ts'
import { capitalize } from '../../ui/shared/capitalize.ts'
import {
  MULTIPLAYER_TYPE_LABELS,
  PLAYER_TYPE_LABELS,
  SERIES_TYPE_LABELS,
} from '../../ui/shared/filter-labels.ts'
import { seenByLabel } from '../../ui/shared/seen-by.ts'
import { getCatalogProvider } from '../catalog/provider.ts'
import type { MediaType } from '../mediaItems.ts'
import { decadeComesFromPick, genreMissNeedsLookup } from './matching.ts'
import type { GenerationParams } from './runs.ts'

// A line of the run's summary. `modelNote` is set when the lever was applied from
// the model's own answer rather than checked against the catalog, which is true of
// exactly two of them and only for books.
export interface ParamLine {
  text: string
  modelNote?: string
}

const BOOK_GENRE_NOTE =
  "Checked against Google Books' categories wherever it has them. It has none at all for " +
  "many older works, and those were kept on the model's word rather than thrown away."

const BOOK_YEAR_NOTE =
  'Applied from the year the model gave for each book. Google Books dates editions, ' +
  'not works — its record for Dune says 2005 — so there is no catalogue year to check this against.'

const SERIES_NOTE =
  "Applied from the model's own answer for each pick. No catalogue the app reads records " +
  'whether a work belongs to a series.'

function sourceLabel(type: MediaType): string {
  const { attributive } = mediaTypeUiFor(type)
  return `${capitalize(attributive)} taste`
}

export function describeParams(params: GenerationParams, mediaType: MediaType): ParamLine[] {
  const lines: ParamLine[] = [
    { text: `Based on: ${params.sourceTypes.map((type) => sourceLabel(type)).join(', ')}` },
  ]
  if (params.genre) {
    lines.push({
      text: `Genre: ${capitalize(params.genre)}`,
      modelNote: genreMissNeedsLookup(mediaType) ? BOOK_GENRE_NOTE : undefined,
    })
  }
  if (params.decade != null) {
    const label =
      params.decadeRelation === 'before'
        ? `Before ${params.decade}`
        : params.decadeRelation === 'after'
          ? `After ${params.decade + 9}`
          : `${params.decade}s`
    // Asked, not restated: the note claims what the filter did, so it reads the
    // same predicate the filter read.
    lines.push({
      text: `Decade: ${label}`,
      modelNote: decadeComesFromPick(mediaType) ? BOOK_YEAR_NOTE : undefined,
    })
  }
  if (params.length) {
    const label = getCatalogProvider(mediaType).lengthOptions.find(
      (option) => option.value === params.length,
    )?.label
    if (label) lines.push({ text: `Length: ${label}` })
  }
  if (params.playerType) {
    lines.push({ text: `Player type: ${PLAYER_TYPE_LABELS[params.playerType] ?? params.playerType}` })
  }
  if (params.multiplayerType) {
    lines.push({
      text: `Multiplayer type: ${MULTIPLAYER_TYPE_LABELS[params.multiplayerType] ?? params.multiplayerType}`,
    })
  }
  if (params.platform) lines.push({ text: `Platform: ${params.platform}` })
  if (params.series) {
    lines.push({
      text: `Series: ${SERIES_TYPE_LABELS[params.series] ?? params.series}`,
      modelNote: SERIES_NOTE,
    })
  }
  // Only ever 'no_one' or 'any' — see ui/shared/seen-by.ts.
  if (params.seenBy) lines.push({ text: `Group history: ${seenByLabel(params.seenBy)}` })
  return lines
}
