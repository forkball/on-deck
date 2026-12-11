// Every feature flag there is. Defined in code rather than created from the
// admin page, the way profile titles are, so a check names a key tsc knows and
// a flag can't be asked about under a misspelling that is simply always off.
//
// What can change at runtime — how far a flag is rolled out, and who is switched
// on or off by hand — lives in the database, and is changed at /admin/flags. A
// flag added here and nowhere else is at 0% for everyone until someone raises it.
//
// Retiring one: delete the check, then the entry here. A row the database still
// holds for a key that is gone is never read again.
//
// Database-free, like the rest of the rules, so they are tested directly.

export interface FeatureFlagDefinition {
  // What the admin page calls it.
  name: string
  // What turning it on changes, for whoever is deciding whether to.
  description: string
}

// Empty while nothing is behind a flag. An entry looks like:
//
//   new_feed: {
//     name: 'New activity feed',
//     description: 'What turning it on changes, for whoever is deciding whether to.',
//   },
//
// The Letterboxd diary sync was the first flag, and shipped to everyone; its
// stored state is what the cleanup on /admin/flags is for.
export const FEATURE_FLAGS = {} as const satisfies Record<string, FeatureFlagDefinition>

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS

export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[]

// One flag's definition. Read through here rather than indexing FEATURE_FLAGS,
// which typechecks to nothing while the catalog is empty.
export function flagDefinition(key: FeatureFlagKey): FeatureFlagDefinition {
  return (FEATURE_FLAGS as Record<FeatureFlagKey, FeatureFlagDefinition>)[key]
}

// A key off a URL or a form, which is any text until checked against the list.
export function parseFeatureFlagKey(value: string | undefined): FeatureFlagKey | null {
  return value != null && Object.hasOwn(FEATURE_FLAGS, value) ? (value as FeatureFlagKey) : null
}
