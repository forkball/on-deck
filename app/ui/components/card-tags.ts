// The genre chips a card in a list shows. The stored tags stay whole, because
// filters and profile titles read them. A card only has room for what tells two
// rows apart: IGDB gives Balatro "strategy", "turn-based strategy (tbs)",
// "indie", "card & board game" and "singleplayer", and with its platforms that
// is eleven chips.
const MAX_CARD_TAGS = 3

// Nearly every game has a single-player mode, so the tag says nothing on a card.
// "Multiplayer" also adds nothing once "coop" or "versus" says which kind.
const QUIET_TAGS = new Set(['singleplayer'])
const MULTIPLAYER_KINDS = ['coop', 'versus']

function containsWord(haystack: string, word: string): boolean {
  return new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(haystack)
}

export function cardTags(tags: string[]): string[] {
  const kept = tags.filter((tag) => {
    if (QUIET_TAGS.has(tag)) return false
    if (tag === 'multiplayer' && MULTIPLAYER_KINDS.some((kind) => tags.includes(kind))) return false
    // A broad genre beside a narrower one that names it ("strategy" beside
    // "turn-based strategy (tbs)") repeats it.
    return !tags.some((other) => other !== tag && containsWord(other, tag))
  })
  // IGDB's "(tbs)", "(rpg)" abbreviations repeat the words in front of them.
  const labels = kept.map((tag) => tag.replace(/\s*\([^)]*\)$/, ''))
  return [...new Set(labels)].slice(0, MAX_CARD_TAGS)
}
