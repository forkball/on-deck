// How a title is compared, and how a person's name is, everywhere either is
// compared: the recommendation matcher, the CSV and Steam importers, IGDB's
// relevance ranking and the book search page's editions.
//
// Two kinds of rule live here. The comparisons — normalizeTitle and what is
// built on it — say when two spellings are one title. The strippers each take
// one kind of thing off a title (a subtitle, a store's year tag, edition
// packaging, series words, a first-volume marker) and are named for it. A caller
// composes the ones its question needs; nothing here knows who is asking.
//
// It imports nothing, deliberately: that is what lets a script use it without
// dragging in the database pool, and every catalog provider use it without a
// cycle through the registry.

// ---------------------------------------------------------------------------
// Comparing a title

// Accents folded to the letter underneath, not dropped: stripping anything outside
// a-z turns "Brontë" into "bront", which matches nothing spelled "Bronte". The two
// sides of a comparison always come from different catalogs, which disagree on this.
//
// NFD splits a letter from its accent so the accent can be dropped, which handles é,
// ü, å and the rest. It does nothing for the letters that are not a base plus a mark
// but characters in their own right — ø, æ, ß, ł — so those are spelled out.
const STRUCK_THROUGH: [from: RegExp, to: string][] = [
  [/ø/g, 'o'],
  [/æ/g, 'ae'],
  [/œ/g, 'oe'],
  [/ß/g, 'ss'],
  [/ł/g, 'l'],
  [/đ|ð/g, 'd'],
  [/þ/g, 'th'],
]

const COMBINING_MARKS = /[̀-ͯ]/g

function foldAccents(text: string): string {
  const folded = text.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase()
  return STRUCK_THROUGH.reduce((carried, [from, to]) => carried.replace(from, to), folded)
}

// "&" means the word — publishers print "The Wrath & the Dawn" and "The Wrath and
// the Dawn" for one book, so a Goodreads "Fire & Blood" is a catalog "Fire and
// Blood", and IGDB's "Ratchet and Clank" is an exact match for "Ratchet & Clank".
//
// Punctuation is deleted rather than replaced with a space, so "Spider-Man" is
// "Spiderman", "S.W.A.T." is "SWAT" and "Kushiel's Dart" is "Kushiels Dart" — all
// pairs the catalogs genuinely print both ways. That loses the opposite pair,
// "WALL-E" against "Wall E"; titlesLikelyMatch's similarity check catches that one
// at 0.8, and a review question catches it on the import path.
export function normalizeTitle(title: string): string {
  return (
    foldAccents(title)
      // Before the punctuation pass, or the symbol is simply dropped and "The Wrath &
      // the Dawn" stops being "The Wrath and the Dawn".
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

// Whether two titles name the same work, for a caller that must not get it wrong.
//
// Word sets rather than edit distance, which ranked these backwards: "Dune House
// Corrino" scored higher against "Dune: The Battle of Corrin" — a different novel —
// than "House Corrino: Dune" did against "Dune: House Corrino".
export function titlesNameSameWork(a: string, b: string): boolean {
  const na = normalizeTitle(a)
  const nb = normalizeTitle(b)
  if (!na || !nb) return false
  if (na === nb) return true

  // The same words in a different order, which is how two catalogs disagree about
  // where a series name belongs: "Twelfth Night, or What You Will" against
  // "Twelfth Night: Or, What You Will".
  const words = new Set(na.split(' '))
  const other = new Set(nb.split(' '))
  if (words.size !== other.size) return false
  for (const word of words) if (!other.has(word)) return false
  return true
}

// What titlesNameSameWork compares: a title's distinct words, in a fixed order. Two
// titles name the same work exactly when their keys are equal and not empty, so a
// title checked against a long list — a person's whole log — keys the list once
// into a Set instead of normalising every pair. Empty for a title with no words.
export function sameWorkKey(title: string): string {
  const normalized = normalizeTitle(title)
  if (!normalized) return ''
  return [...new Set(normalized.split(' '))].sort().join(' ')
}

// Whether every word of one title appears in the other. Separate from the above, and
// never sufficient alone: "The Goldfinch" sits inside "The Goldfinch: A Novel" exactly
// as "Dune" sits inside "Dune: House Harkonnen". Only the author separates a subtitle
// from a sequel, so callers check that too.
export function titleWordsFitInside(shorter: string, longer: string): boolean {
  const inner = normalizeTitle(shorter)
  const outer = new Set(normalizeTitle(longer).split(' '))
  if (!inner || outer.size === 0) return false
  return inner.split(' ').every((word) => outer.has(word))
}

// ---------------------------------------------------------------------------
// A subtitle

// Where a subtitle starts: a colon followed by a space, an em dash spaced or not,
// or a hyphen or en dash with a space either side.
//
// The spaces are what tell a break from a join. A hyphen with none is part of a
// word ("Spider-Man"), an en dash with none is a range ("1914–1918", a store's
// "(2016–)"), and a colon with none is part of a name ("Re:Zero"). An em dash
// is a break however it is set, and American printing sets it closed: "Zen and
// the Art of Motorcycle Maintenance—An Inquiry into Values".
//
// Cut at the separator rather than by prefix: "Foundation" is a prefix of
// "Foundation and Empire", a different novel.
const SUBTITLE_SEPARATOR = /\s*:\s+|\s*—\s*|\s+[-–]\s+/g

// The title before its first subtitle, as written. The whole title when it has
// none; empty when it opens with a separator.
export function mainTitle(title: string): string {
  return (title.split(SUBTITLE_SEPARATOR)[0] ?? '').trim()
}

// The main title, normalised, for comparing it alone.
export function withoutSubtitle(title: string): string {
  return normalizeTitle(mainTitle(title))
}

// Whether a piece of writing names a title, with or without its subtitle. A title
// that is an everyday word ("Her") is found where the word is only a word, so it
// is for a caller that loses little by a false match.
export function namesTitle(text: string, title: string): boolean {
  const words = ` ${normalizeTitle(text)} `
  return [normalizeTitle(title), withoutSubtitle(title)].some(
    (name) => name !== '' && words.includes(` ${name} `),
  )
}

// Every place a title could be cut into a main title and a subtitle, first
// separator first: "Mission: Impossible – Fallout" is "Mission" with
// "Impossible – Fallout", and "Mission: Impossible" with "Fallout".
export function subtitleCuts(title: string): { main: string; subtitle: string }[] {
  return [...title.matchAll(SUBTITLE_SEPARATOR)].map((separator) => ({
    main: title.slice(0, separator.index),
    subtitle: title.slice(separator.index + separator[0].length),
  }))
}

// ---------------------------------------------------------------------------
// Bracketed asides and a store's year tag. These take a title as written and
// give it back as written, since some callers show the result.

// Every bracketed aside — "(Director's Cut)", "[Annotated]" — wherever it falls.
export function withoutBracketedAsides(title: string): string {
  return title.replace(/\s*[([][^)\]]*[)\]]/g, '').trim()
}

// Only the last parenthetical, and only when nothing follows it: a storefront
// appends one to tell two listings apart — "DOOM (1993)", "… (Classic)" — where
// a bracket earlier in the name is more likely the name's own.
export function withoutTrailingParenthetical(title: string): string {
  return title.replace(/\s*\([^)]*\)\s*$/, '').trim()
}

// The year a digital comics store adds to a series name — "(2024-)", "(2021)",
// "(2019-2020)" — so "The Last Halloween (2024-) #1" names the same series as
// the collected "The Last Halloween". Matched on the raw title, before
// normalising drops the brackets and leaves a bare year that looks like a word.
//
// Captures the start year, the dash, and the end year, for a caller that reads
// the tag rather than dropping it (editions.ts reads a comic's run from it).
export const STORE_YEAR_TAG = /\(\s*(\d{4})\s*(?:([-–])\s*(\d{4})?\s*)?\)/g

export function withoutStoreYearTag(title: string): string {
  return title.replace(STORE_YEAR_TAG, ' ').replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------------------
// Words that say how a work is sold or shelved rather than which work it is.
// These take any title and give back a normalised one.

// How a printing is packaged: "Batman Noir: The Long Halloween" is the same pages
// in black and white, "… Deluxe Edition" and "… 30th Anniversary Edition" the
// same book bound again, "Pen & Ink" Noir under another name. Removed wherever
// it falls, since packaging words land mid-title as often as at the end.
//
// Not a rule to trust alone: "Spider-Man Noir" is not Spider-Man, which is why
// editions.ts only drops packaging when the author agrees too. "Absolute" alone
// is not here — Absolute Batman is a series of its own.
const PRINT_PACKAGING =
  /\b(?:(?:\d+(?:st|nd|rd|th)\s+)?anniversary|deluxe|noir|absolute|special|collectors?|expanded|definitive|new)\s+edition\b|\bnoir\b|\bpen and ink\b|\b(?:hardcover|paperback)\b/g

export function withoutPrintPackaging(title: string): string {
  return normalizeTitle(normalizeTitle(title).replace(PRINT_PACKAGING, ' '))
}

// How a game is sold: "Game of the Year", "Definitive", "Remastered", "Gold".
// Cut from the first such word to the end, which is where a store puts it —
// "Painkiller: Gold Edition" is Painkiller — and anything after it ("Edition",
// "Bundle") goes too.
//
// Not the print packaging list above, and not to be merged with it: this one
// cuts the rest of the title and takes words ("collection", "gold", "classic")
// that are ordinary words in a book title, which is a question a game's base
// name can afford to get wrong — it is only ever one more search to try — and a
// book's identity cannot.
const STORE_EDITION =
  /\b(game of the year|goty|definitive|complete|deluxe|ultimate|enhanced|remastered|special|anniversary|legendary|collection|gold|platinum|premium|classic|directors cut)\b.*$/

export function withoutStoreEdition(title: string): string {
  return normalizeTitle(title).replace(STORE_EDITION, '').trim()
}

// "Volume 1", "Vol. I", "Book One": a first volume is printed both with and
// without saying so. Only the first — "Saga Volume 2" keeps its 2.
const FIRST_VOLUME = /\b(?:volume|vol|book)\s+(?:1|i|one)\b/g

export function withoutFirstVolumeMarker(title: string): string {
  return normalizeTitle(normalizeTitle(title).replace(FIRST_VOLUME, ' '))
}

// "Vol. 2" as "volume 2", since catalogs print both.
export function withVolumeSpelledOut(title: string): string {
  return normalizeTitle(title).replace(/\bvol (?=\d)/g, 'volume ')
}

// Publisher filler that names no part of the work: "The Goldfinch: A Novel".
const PUBLISHER_FILLER = /\ba novel\b/g

export function withoutPublisherFiller(title: string): string {
  return normalizeTitle(normalizeTitle(title).replace(PUBLISHER_FILLER, ' '))
}

// A series name without the words that get added or dropped freely around it:
// "The Empyrean", "Empyrean series", "The Empyrean Trilogy" and "Empyrean Book 2"
// are one series. A leading "The" goes, and any run of trailing series words or
// numbers. Catalogs vary the same way — IGDB has both "Portal" and "The Legend of
// Zelda" as written. Empty when nothing is left.
const SERIES_WORDS = /(?: (?:series|trilogy|saga|cycle|duology|quartet|collection|franchise|books?|\d+))+$/

export function withoutSeriesWords(name: string): string {
  return normalizeTitle(name).replace(/^the /, '').replace(SERIES_WORDS, '').trim()
}

// ---------------------------------------------------------------------------
// A person's name

// How a person's name is compared. Spaces go too, unlike a title: catalogs and
// models disagree about how to space initials — "J.R.R. Tolkien" against "J. R. R.
// Tolkien" — and a name is one token to a reader either way.
export function normalizeName(name: string | null | undefined): string {
  return foldAccents(name ?? '').replace(/[^a-z0-9]/g, '')
}

const NAME_SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])

// Whether a word of a name is a generational suffix ("Jr.", "III") rather than
// the surname it follows.
export function isNameSuffix(word: string): boolean {
  return NAME_SUFFIX.has(normalizeTitle(word))
}

// A surname alone, for when the same person is credited under more than one
// spelling of the rest: "Mike Mignola" on one printing and "Michael Mignola" on
// the next. Looser than normalizeName on purpose — two different Mignolas read as
// one — so it is only for a caller that has the title agreeing as well.
export function surnameKey(name: string | null | undefined): string {
  const words = normalizeTitle(name ?? '')
    .split(' ')
    .filter(Boolean)
  while (words.length > 1 && isNameSuffix(words[words.length - 1])) words.pop()
  return words[words.length - 1] ?? ''
}

// ---------------------------------------------------------------------------
// A search query, not a comparison key

// A title respelled for a catalog search that won't match accents or "&": the
// letters kept as written otherwise, case included, since it is sent rather than
// compared.
export function withPlainLetters(title: string): string {
  return title
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/\s*&\s*/g, ' and ')
}
