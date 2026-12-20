import type { MediaType } from './data/mediaItems.ts'
import { MEDIA_TYPES } from './data/schema.ts'
import { routes } from './routes.ts'

// The list itself lives in schema.ts, next to the columns it constrains, so the
// schema and the registry can't name different sets.
export const ACTIVE_MEDIA_TYPES = MEDIA_TYPES

export type ActiveMediaType = (typeof ACTIVE_MEDIA_TYPES)[number]

export const DEFAULT_MEDIA_TYPE: ActiveMediaType = 'movie'

export function parseMediaType(value: unknown): ActiveMediaType | null {
  return ACTIVE_MEDIA_TYPES.includes(value as ActiveMediaType) ? (value as ActiveMediaType) : null
}

// A repeated form field naming media types: unknown values are dropped, the way
// the form's own checkboxes can only send known ones.
export function parseMediaTypes(values: readonly string[]): ActiveMediaType[] {
  return values.map(parseMediaType).filter((value): value is ActiveMediaType => value !== null)
}

// A member's order for the media-type tabs, as users.media_order stores it:
// the types comma-separated, first tab first. Whatever is stored, the answer
// names every active type exactly once — unknown and repeated entries are
// dropped, and a type it doesn't mention (null, or one added since the order
// was saved) goes on the end in registry order — so no caller has to cope with
// a tab going missing. Null and the empty string both mean "never chosen".
export function parseMediaOrder(value: string | null | undefined): ActiveMediaType[] {
  const chosen = (value ?? '')
    .split(',')
    .map((part) => parseMediaType(part.trim()))
    .filter((type): type is ActiveMediaType => type !== null)
  return [...new Set([...chosen, ...ACTIVE_MEDIA_TYPES])]
}

// Null for the registry's own order, so someone who puts it back the way it
// was follows the default again rather than a saved copy of it.
export function serializeMediaOrder(order: readonly ActiveMediaType[]): string | null {
  const normalized = parseMediaOrder(order.join(','))
  return normalized.every((type, index) => type === ACTIVE_MEDIA_TYPES[index]) ? null : normalized.join(',')
}

// The media type a page opens on: the one its URL names, else the member's
// first tab (`parseMediaOrder(user.media_order)`) — not DEFAULT_MEDIA_TYPE. So
// a link that means a particular type has to name it, default or not.
export function openingMediaType(value: unknown, order: readonly ActiveMediaType[]): ActiveMediaType {
  return parseMediaType(value) ?? order[0]
}

// The same, for a page whose tabs include some that aren't a media type — a
// profile's Titles tab. One of `extras` the URL names wins; anything else is
// read as a media type.
export function openingTab<extra extends string>(
  value: string | null,
  order: readonly ActiveMediaType[],
  extras: readonly extra[],
): ActiveMediaType | extra {
  const extra = extras.find((tab) => tab === value)
  return extra ?? openingMediaType(value, order)
}

interface StatusVerbs {
  want: string
  inProgress: string
  done: string
  // Another time through, as a noun: "Log a rewatch".
  repeat: string
}

interface MediaTypeUi {
  slug: string
  tabLabel: string
  // The type's colour: a custom property from public/app.css, so a page marks
  // a card or the type tag without knowing the hex. All four are one
  // placeholder until the colours are chosen; that is app.css's to change.
  hue: string
  singular: string
  plural: string
  attributive: string
  entryNoun: string
  itemNoun: string
  catalogName: string
  rematchPlaceholder: string
  // Sends the "wrong match?" form to where the id it asks for lives. Whether the
  // year helps is per-catalog — see each entry.
  catalogSearchUrl: (title: string, year: number | null) => string
  searchPlaceholder: string
  searchHeading: string
  statusVerbs: StatusVerbs
  creditLabel: string
  // For more than one — the Wachowskis are "Directors".
  creditLabelPlural: string
  pastParticiple: string
  // Closures, not Route objects: routes.movies.show and routes.tv.show are
  // different generic instantiations, and TypeScript won't call a union of
  // their signatures.
  hrefs: {
    search: () => string
    suggest: () => string
    import: () => string
    show: (mediaItemId: number) => string
    log: (mediaItemId: number) => string
    rematch: (mediaItemId: number) => string
    verdict: (mediaItemId: number) => string
  }
}

const WATCH_VERBS: StatusVerbs = {
  want: 'Want to watch',
  inProgress: 'Watching',
  done: 'Watched',
  repeat: 'rewatch',
}
const READ_VERBS: StatusVerbs = {
  want: 'Want to read',
  inProgress: 'Reading',
  done: 'Read',
  repeat: 'reread',
}
const PLAY_VERBS: StatusVerbs = {
  want: 'Want to play',
  inProgress: 'Playing',
  done: 'Played',
  repeat: 'replay',
}

export const MEDIA_TYPE_UI = {
  movie: {
    slug: 'movies',
    tabLabel: 'Movies',
    hue: 'var(--movie)',
    singular: 'movie',
    plural: 'movies',
    attributive: 'movie',
    entryNoun: 'entry',
    itemNoun: 'movie',
    catalogName: 'TMDB',
    rematchPlaceholder: 'Paste a themoviedb.org link or id',
    // Year unused: TMDB's web search ignores ?year=, and folding it into the
    // query text measurably worsens matching.
    catalogSearchUrl: (title) => `https://www.themoviedb.org/search/movie?query=${encodeURIComponent(title)}`,
    searchPlaceholder: 'Search for a movie…',
    searchHeading: 'Search movies',
    statusVerbs: WATCH_VERBS,
    pastParticiple: 'watched',
    creditLabel: 'Director',
    creditLabelPlural: 'Directors',
    hrefs: {
      search: () => routes.movies.search.href(),
      suggest: () => routes.movies.suggest.href(),
      import: () => routes.movies.import.href(),
      show: (id) => routes.movies.show.href({ mediaItemId: String(id) }),
      log: (id) => routes.movies.log.href({ mediaItemId: String(id) }),
      rematch: (id) => routes.movies.rematch.href({ mediaItemId: String(id) }),
      verdict: (id) => routes.movies.verdict.href({ mediaItemId: String(id) }),
    },
  },
  tv: {
    slug: 'tv',
    tabLabel: 'TV',
    hue: 'var(--tv)',
    singular: 'TV show',
    plural: 'TV shows',
    attributive: 'TV',
    entryNoun: 'show',
    itemNoun: 'show',
    catalogName: 'TMDB',
    rematchPlaceholder: 'Paste a themoviedb.org link or id',
    // See the movie entry — TMDB ignores the year on web search.
    catalogSearchUrl: (title) => `https://www.themoviedb.org/search/tv?query=${encodeURIComponent(title)}`,
    searchPlaceholder: 'Search for a TV show…',
    searchHeading: 'Search TV',
    statusVerbs: WATCH_VERBS,
    pastParticiple: 'watched',
    creditLabel: 'Creator',
    creditLabelPlural: 'Creators',
    hrefs: {
      search: () => routes.tv.search.href(),
      suggest: () => routes.tv.suggest.href(),
      import: () => routes.tv.import.href(),
      show: (id) => routes.tv.show.href({ mediaItemId: String(id) }),
      log: (id) => routes.tv.log.href({ mediaItemId: String(id) }),
      rematch: (id) => routes.tv.rematch.href({ mediaItemId: String(id) }),
      verdict: (id) => routes.tv.verdict.href({ mediaItemId: String(id) }),
    },
  },
  book: {
    slug: 'books',
    tabLabel: 'Books',
    hue: 'var(--book)',
    singular: 'book',
    plural: 'books',
    attributive: 'book',
    entryNoun: 'book',
    itemNoun: 'book',
    catalogName: 'Google Books',
    rematchPlaceholder: 'Paste a Google Books link or volume id',
    // Folded into the query text, same as every other catalog's search page —
    // Google Books' web search has no dedicated year filter either.
    catalogSearchUrl: (title, year) =>
      `https://books.google.com/books?q=${encodeURIComponent(year ? `${title} ${year}` : title)}`,
    searchPlaceholder: 'Search for a book…',
    searchHeading: 'Search books',
    statusVerbs: READ_VERBS,
    pastParticiple: 'read',
    creditLabel: 'Author',
    creditLabelPlural: 'Authors',
    hrefs: {
      search: () => routes.books.search.href(),
      suggest: () => routes.books.suggest.href(),
      import: () => routes.books.import.href(),
      show: (id) => routes.books.show.href({ mediaItemId: String(id) }),
      log: (id) => routes.books.log.href({ mediaItemId: String(id) }),
      rematch: (id) => routes.books.rematch.href({ mediaItemId: String(id) }),
      verdict: (id) => routes.books.verdict.href({ mediaItemId: String(id) }),
    },
  },
  game: {
    slug: 'games',
    tabLabel: 'Games',
    hue: 'var(--game)',
    singular: 'game',
    plural: 'games',
    attributive: 'game',
    entryNoun: 'game',
    itemNoun: 'game',
    catalogName: 'IGDB',
    rematchPlaceholder: 'Paste an igdb.com link',
    catalogSearchUrl: (title) => `https://www.igdb.com/search?type=1&q=${encodeURIComponent(title)}`,
    searchPlaceholder: 'Search for a game…',
    searchHeading: 'Search games',
    statusVerbs: PLAY_VERBS,
    pastParticiple: 'played',
    creditLabel: 'Developer',
    creditLabelPlural: 'Developers',
    hrefs: {
      search: () => routes.games.search.href(),
      suggest: () => routes.games.suggest.href(),
      import: () => routes.games.import.href(),
      show: (id) => routes.games.show.href({ mediaItemId: String(id) }),
      log: (id) => routes.games.log.href({ mediaItemId: String(id) }),
      rematch: (id) => routes.games.rematch.href({ mediaItemId: String(id) }),
      verdict: (id) => routes.games.verdict.href({ mediaItemId: String(id) }),
    },
  },
} satisfies Record<ActiveMediaType, MediaTypeUi>

// For code holding a MediaType off a database row. Row types widen the column
// to `string`, so those callers can't index MEDIA_TYPE_UI directly.
export function mediaTypeUiFor(type: MediaType): MediaTypeUi {
  return MEDIA_TYPE_UI[parseMediaType(type) ?? DEFAULT_MEDIA_TYPE]
}
