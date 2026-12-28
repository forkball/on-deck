// What the run filters' stored values are called, for the form that offers them,
// the run page that lists them, and the chat bots, which do both. Genres,
// lengths and platforms carry their own labels on the catalog provider.

export const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020]

export const DECADE_RELATION_LABELS = { before: 'Before', within: 'Within', after: 'After' } as const

export const PLAYER_TYPE_LABELS: Record<string, string> = {
  singleplayer: 'Singleplayer',
  multiplayer: 'Multiplayer',
}

export const MULTIPLAYER_TYPE_LABELS: Record<string, string> = { coop: 'Co-op', versus: 'Versus' }

export const SERIES_TYPE_LABELS: Record<string, string> = {
  series: 'Part of a series',
  standalone: 'Standalone',
}
