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

export const FEATURE_FLAGS = {
  // One flag for the whole of the RSS feature, removals included. Reading the
  // diary and mirroring it are not two features to be sized up separately — a
  // mirror that can only ever add is a half-kept promise — so there is one thing
  // to switch on and one thing to reason about when deciding whether it is on.
  //
  // Removal is the only destructive thing the app does on its own, and there is
  // nothing to restore a row from, so it is narrow by construction: only rows
  // the feed itself wrote (source = 'letterboxd-feed'), and only those published
  // inside the window the feed still covers — see selectRemovable.
  letterboxd_feed_sync: {
    name: 'Letterboxd diary sync',
    description:
      'Connecting a Letterboxd username in settings, and reading that diary feed into the log — new entries, edits and removals. Off, there are no requests to Letterboxd, and a connected username stays on its row, dormant.',
  },
} as const satisfies Record<string, FeatureFlagDefinition>

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS

export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[]

// A key off a URL or a form, which is any text until checked against the list.
export function parseFeatureFlagKey(value: string | undefined): FeatureFlagKey | null {
  return value != null && Object.hasOwn(FEATURE_FLAGS, value) ? (value as FeatureFlagKey) : null
}
