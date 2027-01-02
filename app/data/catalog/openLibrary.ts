import { stripPublisherPromo } from './blurb.ts'
import { hasMatch, hasNamesake, rankByRelevance, type BookFacts } from './bookRelevance.ts'
import { createProviderCircuit } from './circuit.ts'
import { queryWords, type CatalogQuery } from './query.ts'
import { fetchWithRetry } from './retry.ts'
import type { TmdbSearchResult as CatalogSearchResult } from './tmdb.ts'
import { normalizeTitle, subtitleCuts, withoutBracketedAsides } from '../titles.ts'
import { logger } from '../../log.ts'

const log = logger('catalog')

// Open Library allows anonymous callers 1 request/second and identified ones 3,
// and asks for a contact so they can reach a heavy caller instead of throttling
// it silently. The 3x matters for imports, where hundreds of books resolve
// back to back.
//
// A plus-alias rather than the plain address, so anything arriving through it is
// filterable and can be retired on its own. Safe to keep in the source while
// this repository is private; move it to an environment variable before opening
// the repository up.
const USER_AGENT = 'on-deck/1.0 (erosdipede+openlibrary@gmail.com)'

// Open Library needs no API key, but three quirks shape this file:
//  1. Covers 200 on a *missing* image (a 43-byte blank), so `?default=false`
//     is required to make absence detectable.
//  2. The index carries "SUMMARY of…" / "Study Guide…" spam. Real books have
//     readers and/or a cover; the spam has neither.
//  3. Titles are inconsistently split between title and subtitle, so the two
//     have to be joined to get a usable display title.
const OPEN_LIBRARY_BASE = 'https://openlibrary.org'

const SEARCH_FIELDS = [
  'key',
  'title',
  'subtitle',
  'author_name',
  'author_alternative_name',
  'first_publish_year',
  'cover_i',
  'cover_edition_key',
  'publish_year',
  'readinglog_count',
  'ratings_count',
  'number_of_pages_median',
  'subject',
  'series_name',
  // The edition that best fits the query: what an English reader calls a book filed
  // under its original title.
  'editions',
  'editions.title',
  'editions.cover_i',
].join(',')

// Subjects are free-form and unbounded (15-44 per book, mixing BISAC codes,
// plot topics and awards), so unlike TMDB's fixed ids book genres are derived:
// an entry matches if any needle appears in any subject. Order matters — the
// list is truncated to TAG_LIMIT.
const GENRE_MATCHERS: [genre: string, needles: string[]][] = [
  ['graphic novel', ['graphic novel', 'comic book', 'comics', 'manga']],
  ['science fiction', ['science fiction', 'sci-fi', 'science-fiction']],
  ['fantasy', ['fantasy']],
  ['mystery', ['mystery', 'detective']],
  ['thriller', ['thriller', 'suspense']],
  ['horror', ['horror']],
  ['romance', ['romance', 'love stories']],
  ['crime', ['crime']],
  ['historical', ['historical fiction', 'historical']],
  ['biography', ['biography', 'memoir', 'autobiograph']],
  ['young adult', ['young adult', 'juvenile']],
  ['adventure', ['adventure']],
  ['poetry', ['poetry']],
  ['philosophy', ['philosophy']],
  ['science', ['popular science', 'mathematics', 'physics', 'chemistry', 'biology']],
  ['history', ['history']],
]

// The vocabulary offered by the recommendation genre filter.
export const BOOK_GENRES: string[] = GENRE_MATCHERS.map(([genre]) => genre).sort()

const TAG_LIMIT = 4

function deriveGenres(subjects: string[] | undefined): string[] {
  if (!subjects || subjects.length === 0) return []
  const lowered = subjects.map((subject) => subject.toLowerCase())
  const matched: string[] = []
  for (const [genre, needles] of GENRE_MATCHERS) {
    if (lowered.some((subject) => needles.some((needle) => subject.includes(needle)))) {
      matched.push(genre)
      if (matched.length === TAG_LIMIT) break
    }
  }
  return matched
}

interface OpenLibraryDoc {
  key: string
  title?: string
  subtitle?: string
  author_name?: string[]
  first_publish_year?: number
  cover_i?: number
  // The edition the cover belongs to. Absent when no edition has it.
  cover_edition_key?: string
  publish_year?: number[]
  readinglog_count?: number
  ratings_count?: number
  author_alternative_name?: string[]
  series_name?: string[]
  editions?: { docs?: { title?: string; cover_i?: number }[] }
  number_of_pages_median?: number
  subject?: string[]
}

interface OpenLibrarySearchResponse {
  docs: OpenLibraryDoc[]
}

// Work keys come back as "/works/OL123W"; stripped so external_id stays a
// bare token like every other provider's.
function toExternalId(key: string): string {
  return key.replace(/^\/works\//, '')
}

function coverUrl(coverId: number | undefined): string | null {
  // default=false turns a missing cover into a 404 rather than a 200 carrying
  // a blank placeholder, so the "no poster" fallback actually triggers.
  return coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg?default=false` : null
}

// Self-published study aids that shadow popular books. Readership can't
// separate them (students give them more readers than most novels), so they're
// matched on the one consistent thing: title shape.
const STUDY_AID_TITLE =
  /^\s*(summary|study guide|workbook|analysis|conversation starters|key takeaways|sparknotes)\b|\b(study guide|workbook)\b/i

// Sold alongside a book and not the book: a box of several, or something to colour in.
// A set has no single year, author or page count to be right about.
//
// "Companion" is left out on purpose — The Hobbit Companion and A Dune Companion are
// real books people read, and this cannot tell them from an activity book.
const NOT_THE_BOOK_TITLE =
  /\b(collection set|box(ed)? set|books? collection|set of \d+ books?|\d+ books? (collection|set)|colou?ring book|activity book)\b|\[collection\/set\]/i

// No one filter is enough: a missing cover marks index junk (real books have ~94%
// coverage) and takes most summaries with it, the study-aid pattern catches the ones
// that do have covers, and the pattern above catches what was never a book to read.
//
// `query` is what was searched for: someone asking for a workbook or a box set is
// shown them.
export function looksReal(doc: OpenLibraryDoc, query = ''): boolean {
  if (!doc.cover_i) return false

  // Subtitle too: Open Library splits titles inconsistently, so "Fourth Wing" can
  // carry "The Official Coloring Book" in the field next to it.
  const whole = `${doc.title ?? ''} ${doc.subtitle ?? ''}`
  const unwanted = (pattern: RegExp, title: string) => pattern.test(title) && !pattern.test(query)
  return !unwanted(STUDY_AID_TITLE, doc.title ?? '') && !unwanted(NOT_THE_BOOK_TITLE, whole)
}

// A title with no Latin letter in it, which the edition's stands in for: The Brothers
// Karamazov is filed as "Братья Карамазовы". Any other title is kept, in whatever
// language, since the edition depends on the query and a row's title must not.
const NO_LATIN = /^\P{Script=Latin}*\p{L}\P{Script=Latin}*$/u

function displayTitle(doc: OpenLibraryDoc): string {
  const edition = doc.editions?.docs?.[0]?.title
  if (edition && NO_LATIN.test(doc.title ?? '')) return edition
  return doc.subtitle ? `${doc.title}: ${doc.subtitle}` : (doc.title ?? 'Untitled')
}

// A cover no edition has is usually still the book's. When the edition that fits the
// query does have one, that is the safer of the two: Arkham Asylum's work carries the
// cover of a 1920 play.
function bestCover(doc: OpenLibraryDoc): number | undefined {
  return doc.cover_edition_key ? doc.cover_i : (doc.editions?.docs?.[0]?.cover_i ?? doc.cover_i)
}

// first_publish_year is the earliest year on any edition, so one misdated edition
// decides it: a 2019 Arkham Asylum entered as 1920 makes the book sixty-nine years
// older than it is. A first year this far ahead of a run of others is taken for a slip.
// Wide enough to leave Sanditon its 1925, with nothing after it until 1975.
const MISDATED_GAP_YEARS = 55

export function firstPublished(
  doc: Pick<OpenLibraryDoc, 'first_publish_year' | 'publish_year'>,
): number | null {
  const first = doc.first_publish_year ?? null
  const later = [...new Set(doc.publish_year)]
    .filter((year) => first !== null && year > first)
    .sort((a, b) => a - b)
  const misdated = first !== null && later.length >= 3 && later[0] - first > MISDATED_GAP_YEARS
  return misdated ? later[0] : first
}

function toResult(doc: OpenLibraryDoc): CatalogSearchResult {
  return {
    externalId: toExternalId(doc.key),
    title: displayTitle(doc),
    releaseYear: firstPublished(doc),
    tags: deriveGenres(doc.subject),
    posterUrl: coverUrl(bestCover(doc)),
    // How many people have this on a shelf.
    popularity: doc.readinglog_count ?? doc.ratings_count ?? 0,
    // The search index has no description; the works endpoint does, but that's
    // a second request per result.
    overview: null,
    runtimeMinutes: null,
    pageCount: doc.number_of_pages_median ?? null,
    creator: doc.author_name?.[0] ?? null,
    // Every author, for telling an anthology's printings apart from different
    // books of one name (editions.ts) — each printing credits someone else first.
    creators: doc.author_name ?? [],
    // The registry's source for books is Google Books.
    sourceOverride: 'openlibrary',
  }
}

// Long enough for a slow answer, short enough to leave time to ask Google Books.
const SEARCH_DEADLINE_MS = 8_000

// Just over a third of a second, for the 3 requests a second it allows us.
const SEARCH_GAP_MS = 350
let nextSlot = 0

async function waitForSlot(): Promise<void> {
  const wait = nextSlot - Date.now()
  nextSlot = Math.max(nextSlot, Date.now()) + SEARCH_GAP_MS
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
}

async function searchOpenLibrary(query: string, limit: number): Promise<OpenLibraryDoc[]> {
  const url = new URL(`${OPEN_LIBRARY_BASE}/search.json`)
  url.searchParams.set('q', query)
  url.searchParams.set('fields', SEARCH_FIELDS)
  url.searchParams.set('limit', String(limit))
  // Which edition `editions` prefers; it filters nothing out.
  url.searchParams.set('lang', 'en')

  // Open Library resets connections often — measured two ECONNRESETs in three
  // consecutive identical requests — so without the retry a wobble fails a
  // search page or kills an import mid-way.
  await waitForSlot()
  const response = await fetchWithRetry(url, 'Open Library', { 'User-Agent': USER_AGENT }, SEARCH_DEADLINE_MS)
  if (!response.ok) {
    throw new Error(`Open Library search failed: ${response.status} ${await response.text()}`)
  }

  const data = (await response.json()) as OpenLibrarySearchResponse
  return data.docs ?? []
}

// Open Library's own ids, as media_items.external_id holds them: a bare work key.
// Rows carrying one predate the switch to Google Books, or came from a
// search, and there are more of them than Google-sourced rows.
const WORK_KEY = /^OL\d+W$/

export function parseOpenLibraryWorkId(input: string): string | null {
  const trimmed = input.trim()
  if (WORK_KEY.test(trimmed)) return trimmed

  const match = trimmed.match(/\/works\/(OL\d+W)/)
  return match ? match[1] : null
}

// The work record, for a row whose id belongs to this catalog rather than Google
// Books. Asking Google about an OL key can only fail — it did, eleven times in one
// run, and a failed lookup was being read as "not this genre".
//
// Subjects here are the same free-form list the search index carries, so the
// genres derive the same way. The description is worth as much: it is what
// verifyPicksAgainstOverviews reads, and the search index has none.
export async function getWorkById(externalId: string): Promise<CatalogSearchResult | null> {
  const key = parseOpenLibraryWorkId(externalId)
  if (!key) return null

  const url = new URL(`${OPEN_LIBRARY_BASE}/works/${key}.json`)
  const response = await fetchWithRetry(url, 'Open Library', { 'User-Agent': USER_AGENT })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Open Library responded ${response.status}`)

  const work = (await response.json()) as {
    title?: string
    subjects?: string[]
    covers?: number[]
    first_publish_date?: string
    // Sometimes a bare string, sometimes the typed-value shape.
    description?: string | { value?: string }
  }

  const description = typeof work.description === 'string' ? work.description : work.description?.value

  // The work record names its authors only by key, so the index is asked for the
  // rest. Worth a request, not worth failing for: a row made from a pasted link or an
  // import's picker would otherwise have no author.
  const [indexed] = await searchOpenLibrary(`key:"/works/${key}"`, 1).catch((error: unknown) => {
    log.warn(`Open Library index lookup failed for ${key}`, error)
    return []
  })
  const [named] = await withCoverNames(indexed ? [indexed] : [])
  const found = named ? toResult(named) : null

  return {
    externalId: key,
    title: found?.title ?? work.title ?? 'Untitled',
    releaseYear: Number(work.first_publish_date?.match(/\d{4}/)?.[0]) || found?.releaseYear || null,
    tags: deriveGenres(work.subjects),
    posterUrl: found?.posterUrl ?? coverUrl(work.covers?.[0]),
    popularity: found?.popularity ?? 0,
    overview: description ? stripPublisherPromo(description) : null,
    runtimeMinutes: null,
    pageCount: found?.pageCount ?? null,
    creator: found?.creator ?? null,
    creators: found?.creators ?? [],
    // Keeps upserts pointed at the row this came from rather than minting a
    // google-books twin of it.
    sourceOverride: 'openlibrary',
  }
}

// Open when its search is down, so that a search goes straight to Google Books
// rather than waiting out the deadline first.
const circuit = createProviderCircuit('Open Library', 3, 60_000)

const SEARCH_LIMIT = 20

// What Lucene would read as an operator: "Dune: House Atreides" asks for a field
// called Dune. A hyphen or apostrophe inside a word stays.
function plainWords(text: string): string {
  return text
    .replace(/[:"()[\]{}^~*?\\/!+|]|&&/g, ' ')
    .replace(/(^|\s)-+/g, '$1')
    .replace(/\b(AND|OR|NOT)\b/g, (word) => word.toLowerCase())
    .replace(/\s+/g, ' ')
    .trim()
}

// "jk rowling" as "j k rowling", which is how the index splits "J. K. Rowling". Two
// or three consonants are initials unless they are a title.
const INITIALS = /\b(?!(?:dr|mr|mrs|st)\b)[b-df-hj-np-tv-xz]{2,3}\b/gi

function withInitialsApart(name: string): string {
  return name.replace(INITIALS, (initials) => initials.split('').join(' '))
}

// The ways to ask for a book, first choice first. One way may be several queries,
// whose answers are read together.
//
// Confined to a field first: those answer in a fraction of the time, and free text is
// what Open Library times out on — "the women" failed every time that way. Free text
// is for what the fields miss: a title worded differently from the index, or an author
// typed somewhere other than the end.
export function openLibraryQueries(query: CatalogQuery): string[][] {
  if (query.isbn) return [[`isbn:${query.isbn}`]]
  const words = plainWords(wantedWords(query))
  if (!words) return []
  if (query.title) {
    const title = plainWords(withoutSeriesTag(query.title))
    const creator = plainWords(query.creator ?? '')
    return [[creator ? titleBy(title, creator) : `title:(${title})`], [words]]
  }

  const ways = [`title:(${words})`, `author:(${withInitialsApart(words)})`, titleThenAuthor(words)]
  return [ways.filter((way) => way !== null), [words]]
}

function titleBy(title: string, creator: string): string {
  return `(title:(${title}) AND author:(${withInitialsApart(creator)}))`
}

// "it stephen king": typed words whose last one or two are the author. Null for a
// single word.
function titleThenAuthor(words: string): string | null {
  const all = words.split(' ')
  const splits = [1, 2]
    .filter((count) => count < all.length)
    .map((count) => titleBy(all.slice(0, -count).join(' '), all.slice(-count).join(' ')))
  return splits.length > 0 ? splits.join(' OR ') : null
}

// Goodreads writes the series into the title, "Iron Flame (The Empyrean, #2)", which
// no catalog's title has.
function withoutSeriesTag(title: string): string {
  return withoutBracketedAsides(title) || title
}

function wantedWords(query: CatalogQuery): string {
  const title = query.title ? withoutSeriesTag(query.title) : queryWords(query)
  return [title, query.creator?.trim()].filter(Boolean).join(' ')
}

function describe(doc: OpenLibraryDoc): BookFacts {
  const whole = doc.subtitle ? `${doc.title}: ${doc.subtitle}` : doc.title
  return {
    titles: [whole, ...(doc.editions?.docs ?? []).map((edition) => edition.title)].filter(
      (title): title is string => !!title,
    ),
    creators: [...(doc.author_name ?? []), ...(doc.author_alternative_name ?? [])],
    series: doc.series_name,
    readers: doc.readinglog_count ?? 0,
  }
}

export interface OpenLibraryAnswer {
  results: CatalogSearchResult[]
  // Whether any of them answers the query. When not, they are only the closest it has.
  matched: boolean
  // Whether one is called what was asked for, so that asking another way could not
  // find better.
  named: boolean
}

const NOTHING: OpenLibraryAnswer = { results: [], matched: false, named: false }

// How long the first way of asking gets before the second is started alongside it.
const SECOND_WAY_AFTER_MS = 2_000

// Ranked and with the unrelated dropped — see bookRelevance.ts. Throws only when
// every way of asking failed.
export async function searchOpenLibraryBooks(query: CatalogQuery): Promise<OpenLibraryAnswer> {
  const [first, second] = openLibraryQueries(query)
  if (!first) return NOTHING
  if (circuit.isOpen()) throw new Error('Open Library is not answering — search skipped')

  return circuit.run(() => {
    const ask = async (way: string[]) => judge(query, await withCoverNames(await searchTogether(way)))
    return second
      ? bestOf(
          () => ask(first),
          () => ask(second),
        )
      : ask(first)
  })
}

// How long the names are worth waiting for: a search is right without them.
const COVER_NAMES_DEADLINE_MS = 2_000

// What each cover's edition adds to its title. Never changes, so it is asked once.
const coverNames = new Map<string, string | null>()
const COVER_NAMES_MAX = 2_000

interface EditionDetails {
  title?: string
  subtitle?: string
}

// Comics filed under the character alone, given the name on their cover. Open Library
// has The Long Halloween as plain "Batman" by Jeph Loeb, which reads as some other book
// and can't be told for a second entry of one it also has in full.
async function withCoverNames(docs: OpenLibraryDoc[]): Promise<OpenLibraryDoc[]> {
  const bare = docs.filter(
    (doc) => doc.cover_edition_key && !doc.subtitle && deriveGenres(doc.subject).includes('graphic novel'),
  )
  const unknown = bare.filter((doc) => !coverNames.has(doc.cover_edition_key!))
  if (unknown.length > 0) {
    try {
      const url = new URL(`${OPEN_LIBRARY_BASE}/api/books`)
      url.searchParams.set('bibkeys', unknown.map((doc) => `OLID:${doc.cover_edition_key}`).join(','))
      url.searchParams.set('jscmd', 'details')
      url.searchParams.set('format', 'json')
      const response = await fetchWithRetry(
        url,
        'Open Library',
        { 'User-Agent': USER_AGENT },
        COVER_NAMES_DEADLINE_MS,
      )
      if (!response.ok) throw new Error(`Open Library responded ${response.status}`)
      const found = (await response.json()) as Record<string, { details?: EditionDetails }>
      if (coverNames.size > COVER_NAMES_MAX) coverNames.clear()
      for (const doc of unknown) {
        const details = found[`OLID:${doc.cover_edition_key}`]?.details
        coverNames.set(doc.cover_edition_key!, details ? nameOnCover(doc.title ?? '', details) : null)
      }
    } catch (error) {
      log.warn('Open Library cover names failed', error)
    }
  }
  return docs.map((doc) => {
    const name = bare.includes(doc) ? coverNames.get(doc.cover_edition_key!) : null
    return name ? { ...doc, subtitle: name } : doc
  })
}

// The edition's subtitle, when its title is the work's: "the long Halloween" for
// "Batman". Null for an edition called something else, or nothing more.
export function nameOnCover(workTitle: string, { title, subtitle }: EditionDetails): string | null {
  const whole = withoutBracketedAsides(subtitle ? `${title}: ${subtitle}` : (title ?? ''))
  const cut = subtitleCuts(whole).find(({ main }) => normalizeTitle(main) === normalizeTitle(workTitle))
  return cut?.subtitle.replace(/[\s.]+$/, '') || null
}

// Every query's results, each book once. Fails only when all of them did.
async function searchTogether(queries: string[]): Promise<OpenLibraryDoc[]> {
  const answers = await Promise.allSettled(queries.map((sent) => searchOpenLibrary(sent, SEARCH_LIMIT)))
  const answered = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []))
  if (answered.length === 0) throw (answers[0] as PromiseRejectedResult).reason
  return [...new Map(answered.flat().map((doc) => [doc.key, doc])).values()]
}

// The first answer to name the book. With none, the second way's match, then the
// first's, then whatever either found.
async function bestOf(
  askFirst: () => Promise<OpenLibraryAnswer>,
  askSecond: () => Promise<OpenLibraryAnswer>,
): Promise<OpenLibraryAnswer> {
  type Outcome = OpenLibraryAnswer & { error?: unknown }
  const quietly = (answer: Promise<OpenLibraryAnswer>): Promise<Outcome> =>
    answer.catch((error: unknown) => ({ ...NOTHING, error }))

  const first = quietly(askFirst())
  const waited = new Promise<null>((resolve) => setTimeout(() => resolve(null), SECOND_WAY_AFTER_MS))
  const early = await Promise.race([first, waited])
  if (early?.named) return early

  const second = quietly(askSecond())
  const named = await Promise.race([
    first.then((answer) => (answer.named ? answer : second)),
    second.then((answer) => (answer.named ? answer : first)),
  ])
  if (named.named) return named

  const [one, two] = await Promise.all([first, second])
  const answered = [two, one].filter(({ error }) => error === undefined)
  if (answered.length === 0) throw one.error
  return (
    answered.find(({ matched }) => matched) ??
    answered.find(({ results }) => results.length > 0) ??
    answered[0]
  )
}

function judge(query: CatalogQuery, docs: OpenLibraryDoc[]): OpenLibraryAnswer {
  // The identifier has already decided it, cover or not.
  if (query.isbn) {
    const byReaders = docs.sort((a, b) => (b.readinglog_count ?? 0) - (a.readinglog_count ?? 0))
    return { results: byReaders.map(toResult), matched: docs.length > 0, named: docs.length > 0 }
  }

  const wanted = wantedWords(query)
  const real = docs.filter((doc) => looksReal(doc, wanted))
  return {
    // Two queries' worth was asked for; each result shown is also a row written.
    results: rankByRelevance(wanted, real, describe).slice(0, SEARCH_LIMIT).map(toResult),
    matched: hasMatch(wanted, real, describe),
    named: hasNamesake(wanted, real, describe),
  }
}
