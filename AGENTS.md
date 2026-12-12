# On Deck Scaffold Agent Guide

This app was scaffolded with `remix new`. Use these conventions when continuing to build it out.

## Commands

```sh
npm i
npm run start
npm test
npm run typecheck
npm run check   # before every push: format, typecheck, tests — what CI runs
```

Run `npm run check` before pushing, every time, and fix what it finds rather
than pushing for CI to find it. It is CI's `verify` job minus the release
step: `format:check` (oxfmt), `typecheck` (tsc, the bundle check, knip,
jscpd), then the tests. `npm run format` fixes formatting.

Without `DATABASE_URL`, the database-backed tests skip and `npm run check`
still passes, so a green local run says nothing about them. CI runs them against Postgres. A change that touches `app/data`, a
controller or a migration needs them run locally first: `npm run db:up && npm
run db:migrate` with Docker, or any Postgres 17 with `DATABASE_URL` pointed at
it. Say which you ran when you report a change as tested.

Work handed to another agent or session is not checked until you check it.
Its report of what passed is a claim: run `npm run check` on its branch
yourself before opening or merging its pull request, and read its diff for
anything its summary leaves out.

## Building Features

Refer to ./.agents/skills/remix/SKILL.md

## Layout

File names are kebab-case under `app/actions`, `app/ui` and `app/browser`, and
camelCase under `app/data` and `app/middleware`. The split is by layer, not by
preference: route-area files are named after the URL segment they serve, data
and middleware modules after the export they carry.

- `app/routes.ts` defines the route contract
- `app/router.ts` wires routes to route handlers
- `app/mediaTypes.ts` is the media-type registry — the vocabulary (`ActiveMediaType`,
  `parseMediaType`) plus the per-type table of nouns, copy, status verbs and href
  builders. Lives at the app root because every layer reads it and it depends on
  `routes.ts`.
  It also holds `parseMediaOrder`, a member's chosen order for the media-type
  tabs (`users.media_order`, set on the Media order tab in settings). Pages that
  lay out a tab per type take it as `order` on `MediaTabs`/`MediaTabLinks`, and
  open on its first entry when the URL names no type (`openingMediaType`, or
  `openingTab` for a page with tabs that aren't a type) — not on
  `DEFAULT_MEDIA_TYPE`, which is left only as the fallback for a form post that
  names no type. So a link meaning a particular type names it, default or not.
  The list of types itself is `MEDIA_TYPES` in `data/schema.ts`, next to the
  columns it constrains; `ACTIVE_MEDIA_TYPES` is that list.
- `app/interactionStatus.ts` holds the interaction-status vocabulary — parsing,
  per-type labels and badge colors for `want_to_consume`/`in_progress`/`consumed`/
  `not_interested`. Split out from `mediaTypes.ts` since a status isn't a media
  type; it still reads the per-type verb table off `MEDIA_TYPE_UI` rather than
  duplicating it.
- `app/actions/` holds controllers and the pages they own
- `app/assets.ts` owns the server-side asset pipeline used by the asset route and renderer
- `app/browser/` is the code that reaches the browser: one module per
  `clientEntry`, plus `app/browser/shared/` for code shared *between client
  entries* and never rendered on the server.
- `app/ui/` holds server-rendered UI shared across route areas: `components/`
  for pieces, `pages/` for whole pages more than one route area renders, and
  `shared/` for the few primitives rendered on **both** sides.

Only `app/ui/shared/` may be imported by a client entry, and it is allowlisted
for exactly that. Keep it free of anything that reaches routes, the media-type
registry or `app/data` — those are what make the rest of `app/ui` unbundlable.
`npm run typecheck` enforces this: after `tsc`, `scripts/check-browser-bundle.ts`
compiles every module under `app/browser` and `app/ui/shared` through the real
asset server, and fails if one of them can no longer be bundled.

`npm run typecheck` also fails on dead code: `tsc` with `noUnusedLocals` on an
import or variable nothing reads, and then `knip` (`knip.json`) on an export
nothing imports. An export only its own file uses is allowed. Delete what they
find rather than silencing it; the one exception is something used in a way an
import checker can't see — a table read only by name in raw SQL — which takes
`/** @public */` and a comment saying why.

`npm run typecheck` also fails on copied code: `jscpd` (`.jscpd.json`) on any
block of 8 or more lines repeated across `app/` or `scripts/`. Don't raise its
thresholds or exclude a file to get past it. Fold the copy into one shared
piece, per "Duplication becomes a component or a function" below. It only
catches a copy after it is written, so search for the shared piece first.

Server modules importing a client entry (`nav.tsx` rendering
`<NotificationBell/>`) is normal and expected: that is how one gets placed on a
page. What should not happen is the reverse — a client entry importing server
UI — or server code importing something out of `app/browser/` that is not a
client entry.

The `app/browser` / `app/ui` split is browser-vs-server, not "frontend vs
something else". It is enforced by `allowFiles` in `app/assets.ts`, which
gates the whole transitive import graph and fails closed: a client entry that
reaches server code answers `IMPORT_NOT_ALLOWED` rather than bundling it. Widening that
list is what makes a directory reachable from the browser — the directory name
does nothing on its own.
- `app/middleware/` holds request lifecycle concerns. `stack.ts` is the
  router's middleware list, kept out of `router.ts` so `context.ts` can derive
  the action context types from it without a cycle
- `app/data/` holds persistence and the services built on it, in subdirectories:
  - `app/data/` root: `db`, `schema`, `mediaItems`, `mediaMetadata`, `users`,
    `follows`, `notifications`, `mediaSummary`, `watchProviders`, `watchRegion`,
    `titles`. `titles` is how a title or a person's name is compared, for every
    caller — the recommendation matcher, the CSV and Steam importers, IGDB's
    relevance ranking, the book search page's editions and the backfill script.
    It holds the comparisons (`normalizeTitle`, `sameWorkKey`, `normalizeName`,
    `surnameKey`…) and the strippers, each named for the one thing it takes off
    a title: a subtitle (one separator rule for everyone), bracketed asides, a
    store's year tag, print packaging, a store's edition words, a first-volume
    marker, publisher filler, series words. Callers compose the strippers they
    need; `titles` knows nothing about who calls it. Where two callers ask
    different questions it keeps two named rules rather than one that serves
    neither — print packaging (dropped anywhere, only with the author agreeing)
    against a game's edition words (cut to the end, only to try one more
    search); `normalizeName` against the looser `surnameKey`. Parsing that is
    only about grouping comics — issue numbers, runs — stays in `editions`. A
    title rule found anywhere else belongs here. It imports nothing,
    deliberately: that is what lets a script use it without dragging in the
    database pool. `test/title-rules-corpus.test.ts` runs every caller over one
    corpus, so a change to a rule shows up as a changed row.
    `watchProviders` is streaming availability, stored apart from metadata
    because it goes stale and is refetched weekly; `watchRegion` is the country
    it is shown for, guessed from Accept-Language and database-free so the
    guess is tested directly
  - `app/data/mail.ts` sends email through Resend (`RESEND_API_KEY`, `MAIL_FROM`),
    and builds absolute links from `APP_URL` — never from the request, since a
    reset is requested by whoever fills in the form. With no key, nothing is
    sent and development logs the message instead.
  - `app/data/passwordResets/` — "Forgot your password?". `tokens` holds the
    rules (expiry, single use, the hourly caps per account and per IP — the IP
    is Fly's `Fly-Client-IP`, read in `actions/auth/forgot/client-ip.ts`) and `email` the
    message, both database-free; `requests` applies them. Only a token's hash
    is stored. Changing a password, by reset link or on the profile, goes
    through `replaceUserPassword`, which bumps `users.session_version`: login
    cookies carry the version they were issued under, so every other device is
    logged out. Every login is written by `logIn` in `middleware/auth.ts` —
    don't set the session's `auth` by hand, or the cookie won't verify
  - `app/data/catalog/` — external metadata providers behind one `CatalogProvider`
    interface (`provider.ts` is the registry; `tmdb`/`openLibrary`/`igdb` implement it).
    `query.ts` is what a caller asks for — a title, or the text a person typed, plus
    a creator or an isbn where one is known. Rendering that into a query string is
    each provider's own business, since only Google Books can confine a term to a
    field (`intitle:`/`inauthor:`). It imports nothing, for the same reason
    `titles.ts` doesn't: every provider needs it, and importing the registry to get
    it is a cycle.
    `editions.ts` decides which book search results are printings of one work
    (Google Books ids a volume, not a work) so the search page shows one card per
    book, keeping the edition the searcher logged — the same title and any shared
    credited name, so an anthology whose printings each list a different
    contributor first still reads as one book. The title comparison ignores
    packaging ("Deluxe Edition", "Noir") and a store's year tag ("(2024-)"); a
    result with no author joins the one book of its title, if only one. It also gathers a comic's
    single issues ("… #3") under the collected edition that binds them when it
    came back too, else into one entry per series and run — the year tag is
    dropped from the title but kept as the run, so "Batman (2011-2016)" and
    "Batman (2016-)" stay two series, and an untagged issue joins the run whose
    years hold it. Untagged issues of one title that repeat an issue number are
    two runs no tag named, and are parted by shared credits — only then, since
    credits are what Google gets wrong — and each named for the name credited on
    most of its issues ("Batman (King)"), which is what its series row is keyed
    on; usually stable, though Google crediting the artist on more issues can
    name it for them. Separate works, so listed
    rather than collapsed, and only results tagged as comics, since numbered
    novel series ("Goosebumps #1") fit the same pattern.
    Database-free, and it only shapes the page — the rows stay separate.
    `series.ts` gives a series whose issues came back with no collected edition
    a book row of its own (`external_source` `series`, keyed on the series
    title and run), made by the search that needs it, so the series can be logged; its
    issues fold out under it as they would under a volume. No catalog owns that
    source, so it is never enriched and has no catalog page.
    `retry.ts` holds the shared GET-with-backoff the two book providers use;
    `circuit.ts` holds the per-provider "stop asking, it's down" rule, which is
    policy each provider opts into rather than something the registry applies
  - `app/data/imports/` — log importers (`csv` is shared plumbing) and `steamApi`.
    A CSV upload is staged rather than written straight to the log: `letterboxd`
    parses, `batches` persists the batch and the decisions review writes onto it,
    `matcher`/`worker` do the catalog lookups in the background, and `resolve`
    settles the whole batch at once so a nearest-year fallback can't take an
    entry an exact match already holds. `classify` and `review` hold the rules —
    confidence, conflicts, duplicates, counts — and are free of the database so
    they can be tested directly. `importError` is the one failure whose message
    an import page shows (a file that isn't the export, a private Letterboxd
    profile); anything else thrown is logged and the page gets a generic line —
    the rule `GenerationError` holds for recommendation runs. A Steam failure
    is not thrown: `steamApi` returns it as an outcome, worded the same way.
    A Steam library is staged the same way (`profile/imports/games` reads it from
    `steamApi` and calls `createBatch`), but matched by a strategy of its own,
    chosen in `matcher` by the batch's source: no year to settle on, so exact
    title over a few search variants or `not_found`, and editions that land on
    one game folded into one row (`mergeEditions`). Those rules — which entries
    are games, status from playtime, the variants, the merge — are in `steam`,
    database-free
  - `app/data/profileTitles/` — titles. A title is a genre and a role ("Art
    House Projectionist"), and each is a credit a member earns. `catalog` holds
    every credit, the one word it earns and the threshold that earns it
    (database-free, so the rules are tested directly) — each genre a ladder of
    credits at 5, 10, 50 and 100, its rungs keyed so a credit already earned
    keeps its key; `unlocks` gathers the
    stats, records what they earn in `user_titles` and sends the unlock
    notification. Credits are kept once earned. Everyone holds the starter
    credits ("Newborn Baby") from signup, worn until they choose; those are never
    announced. `checkTitleUnlocksQuietly` is called after the writes that can
    earn one, and your own profile checks again to catch feed
    syncs. Your own credits are chosen on the Titles tab of your own profile
    (`?tab=titles`), and only there; someone else's are the Titles tab on their profile, which lists only
    the credits they hold. The title
    under the name is plain text. Every credit has a `group` ("Horror",
    "Films", "Social"), which that tab's CSS-only filter reads.
    `unlocks` runs its SQL through the `db` it is handed rather than the app's
    pool, which is what lets `scripts/backfill-titles.ts`
    (`npm run prod:backfill-titles`) reuse it. `/admin/credits` shows how many
    members hold and wear each credit, counts only
  - `app/data/featureFlags/` — one system for gating a feature by member.
    `catalog` defines every flag in code, so a check names a key tsc knows;
    the database holds only what changes at runtime (`feature_flags`,
    `feature_flag_users`), set at `/admin/flags`. `rollout` is the rule,
    database-free: a hand assignment, on or off, wins over the rollout, and the
    rollout is a stable hash of flag and member into 0–99, so raising the
    percentage only ever adds members, and each flag draws different ones.
    `flags` reads and writes the state — `isFeatureEnabled(db, key, user)` is
    what a gated feature asks, one uncached query, so a change is in force on
    the next request. A controller whose routes are the feature lists
    `requireFeature(key)` (`middleware/requireFeature.ts`) after `requireAuth`,
    which answers 404 to anyone it is off for. Users are the only target for
    now. Admin opens no feature by itself: a new admin is switched on like
    anyone else. Shipping a flagged feature means deleting its checks and its
    catalog entry; its stored state then shows as retired on `/admin/flags`.
    Every release (`npm run release`, fly.toml's `release_command`, after the
    migrations) runs `db/retire-flags.ts`, which stamps each defined flag's
    `last_defined_at` and deletes flags undefined for a week (`retirement`) —
    a week so a rollback to code from before a flag existed doesn't wipe it.
    That is the only way flag state is deleted. The catalog
    can be empty — read a definition through `flagDefinition`, since indexing
    an empty `FEATURE_FLAGS` typechecks to `never`
  - `app/data/recommendations/` — the generation pipeline: `picks` asks the model,
    `matching` resolves picks to catalog entries, `exclusions` decides what a run
    may not suggest (database-free, so the rule can be tested directly),
    `unmatched` decides which picks no catalog entry was found for a run still
    shows, as the model gave them (database-free for the same reason), `runs`
    persists them, `generate` orchestrates those, `jobs`/`worker` run it in the
    background, `dailyLimit` caps how many runs one account can generate in 24
    hours (`users.is_admin` is exempt — granted only by `scripts/set-admin.ts`),
    and `lucky` holds the once-a-day one-pick draw. A lucky run is an ordinary
    run with `recommendation_runs.is_lucky` set: same queue, same stages, one
    result, a stricter exclusion rule, and its own cap — the run row itself is
    the record that the day's pick has been drawn
- The admin area (`/admin`, `app/actions/admin/`) is for `users.is_admin` only:
  every controller under it lists `requireAdmin` after `requireAuth`, which
  answers 404, so to anyone else it isn't there. The only way in is a link on an
  admin's own profile. Admins make and revoke other admins at `/admin/admins`
  (`setUserAdmin` in `data/users.ts`; nobody can revoke themselves, so there is
  always one left); `scripts/set-admin.ts` is for the first. Its pages share
  `admin-styles`, `outcome` (a form post's notice or error, carried on the
  redirect and shown as a toast), `member-field` (naming a member by username
  or email) and `delete-form`
- `db/` holds migrations, `public/` static files served from the app root

## Route Ownership

- Start from `app/routes.ts` and map each route to the narrowest owner on disk.
- Put top-level route actions in `app/actions/controller.tsx`.
- Add `app/actions/<route-key>/controller.tsx` for nested route maps that need their own actions or middleware.
- Keep route-owned page modules next to the route that owns them — a page one
  controller renders lives beside it (`app/actions/profile/page.tsx`).
- A page rendered by more than one route area goes in `app/ui/pages/`, not
  `app/actions/`. That is the only thing separating the two locations.
- Everything import-related under the profile lives in
  `app/actions/profile/imports/`: the shared flow at its root (`controller`
  for the staged batch routes `routes.profile.imports`, `matching-page`,
  `review-page`, `discard-import`, `import-page` for the source picker,
  `file-import-actions` for the upload flow, `waiting-imports`) and a folder
  per source, each holding the controller for a route key in `app/routes.ts`:
  `books` (`importBooks`), `games` (`importGames`, a Steam library),
  `letterboxd-upload` (`importMovies`, the CSV export), `letterboxd-feed`
  (`letterboxd`, naming a diary to follow) and `steam` (`steam`, linking the
  account). The folder names are on-disk only; the URLs stay as they are.

## Build-Out Notes

- Prefer putting code in the narrowest owner before introducing shared modules.
- Duplication becomes a component or a function, not a copy. The second time
  something would be written out — markup, a look, a lookup table, a helper —
  extract it and have both places use it: a component if it renders, a
  function if it computes something or returns styles (`card()`). Search for
  it before writing it: most of what a page needs is already one of
  `Page`, the form controls, `card()`, the `MEDIA_TYPE_UI` table or a module
  under `app/data`. A near-copy that differs in one detail is still a copy;
  give the shared piece an option for the difference rather than a second
  version beside it. It goes in the narrowest owner every user can reach —
  beside them when they are in one route area, `app/ui/components` when
  several are, `app/ui/shared` when a client entry needs it too — in a
  module named for what it holds, per the next point. When a change touches
  a copy that already exists, fold it into the shared piece in the same
  change rather than editing both.
- A module past about 500 lines usually holds several things. Split it by
  what each piece is before adding to it, as `profile/imports/review/` is
  split one file per card. A table of data (`profileTitles/catalog.ts`) is
  the exception.
- A feature's routes live under one folder named for it, one subfolder per
  source or step, not as sibling folders of the area around it, as the import
  pages live under `profile/imports/`. A folder is named for what it holds.
- A one-off script in `scripts/` (a backfill, a retag) is deleted once it
  has run in production, in its own change that says so. A script that stays
  has an `npm run` entry in `package.json`, which is how a reader tells the
  two apart. `scripts/pool.ts` opens a script's database; don't build another.
- Every date on a page is formatted by `app/ui/components/dates.ts`
  (`formatDay`, `formatDayRange`), pinned to `en-GB` and UTC. Don't call
  `toLocaleDateString` or `Intl.DateTimeFormat` anywhere else, and don't pass
  `undefined` for a locale: on the server that means the server's locale,
  not the viewer's.
- Avoid generic dumping-ground directories like `app/lib/`, `app/utils/` or
  `app/components/`. Name a directory for what is in it; if you can't, the
  grouping is probably wrong.
- Before adding a per-type lookup table (nouns, labels, verbs), check
  `app/mediaTypes.ts` — it almost certainly already has the field. Code holding
  a `MediaType` off a database row wants `mediaTypeUiFor`, since the row types
  widen the column to `string`.
- `media_items` rows are shared by everyone who logged that work, so anything that
  rewrites one changes other people's logs — `rematchMediaItem` repoints the row
  and can merge two of them, which is why the route calling it is admin-only.
  A member correcting a bad match for themselves does it through the import
  review (`repointRow`), which changes which existing row a staged row points at
  and leaves the catalog alone.
- Every page renders through `Page` (`app/ui/components/page.tsx`), which owns
  the nav, the column width (`narrow`/default/`wide`), the back link and the
  `<h1>`. Don't lay out `<Document>`/`<Nav>`/`<main>` by hand: that is how the
  pages drifted into putting their titles at different heights.
- Every visible control renders through `app/ui/shared/form-controls.tsx`:
  `Button` (with a `variant` rather than a class string), `ButtonLink`,
  `Link` (every `<a>`, also with a `variant`, and `external` for a new tab),
  `ToggleLabel` (a `<label>` that opens a modal or drawer), `TextInput`,
  `Select` and `Textarea`, plus `buttonFrameClass` for a `<span>`
  or `<summary>` that has to look like a button. A text control is named by
  a `Field` — with `labelHidden` when the page around it already says what
  it is, such as a search box, so a screen reader still gets a name. Checkboxes and radios come
  only as `CheckboxOption`/`RadioOption` — the control with its label and an
  optional `hint` under it — inside a `ChoiceGroup` (`<fieldset>` + `<legend>`)
  when several answer one question; there is no bare `Checkbox` to lay a label
  beside by hand. They render UIkit's classes (`uk-button`, `uk-input`, …), and
  the app's colours and the variants UIkit has none for are in `public/app.css`.
  `test/form-controls.test.tsx` fails on a raw
  `<button>`, `<input>`, `<select>`, `<textarea>`, `<a>` or `<label>` anywhere
  else; hidden inputs, the invisible toggles CSS reads (tabs, modal, carousel)
  and the components that own a `<label>` of their own are listed there
  with the reason. A call site's `mix` is for layout; a different look is a new
  variant — app.css is unlayered, so it beats a call site's `css()` look rule.
- UIkit (`public/vendor/uikit`, CSS only, no JS) is imported into the `uikit`
  cascade layer in `document.tsx`, ranked below `rmx`, the layer `css()` writes
  into: weakest to strongest, it is UIkit, then `css()`, then `app.css`. So a
  call site's margin beats UIkit's heading and paragraph margins. Avoid UIkit
  classes that use `!important` (`uk-link-reset`, the `uk-margin-*` and
  `uk-text-*` utilities): an important declaration in a lower layer beats
  every later one. To upgrade UIkit, replace `uikit.min.css` from the npm
  package's `dist/css`.
- Every boxed surface — a panel, a row in a list, a notice — takes its frame
  from `card()` in `app/ui/shared/card.ts`, spread into the call site's own
  `css()` beside its layout: `css({ ...card({ padding: 'row' }), display:
  'flex' })`. Padding is steps of the spacing scale (`panel`, `row`, `tight`,
  `roomy`; `space` in `app/ui/shared/spacing.ts`), `tone` is what the card is
  saying (`notice`, `attention`, `danger`) and `edge` is a left stripe in a
  media type's hue. A heading inside a card is `CARD_HEADING`; a page's
  section headings are plain `<h2>`s at UIkit's size. Chips, pills and poster
  placeholders are not cards.
- Colours come from the custom properties at the top of `public/app.css`
  (`var(--muted)`, `var(--rule)`, `var(--accent)`…), not hex literals at call
  sites: `#888` fails contrast on the paper. A media type's colour is
  `MEDIA_TYPE_UI[type].hue`, for marking a card or the `MediaTypeTag`; tabs stay one colour. The four are a shared placeholder
  in `app.css` until real ones are chosen.
- Tests live in `test/`, usually one file per module under test
  (`import-review.test.ts` covers `data/imports/review.ts`), though a few cover
  a pair — `lucky.test.ts` holds both `lucky` and `exclusions`. `npm test` runs
  them on the node:test runner.
- Database-backed tests skip themselves unless `DATABASE_URL` is set, so the
  suite runs on a machine with no Postgres — it just covers less. This is what
  the database-free modules buy: `classify`, `review` and `exclusions` hold the
  rules and are tested directly, so the rules stay covered either way.
  The condition itself is `skipWithoutDatabase` in `test/support/db.ts`, and
  every database-backed file takes it from there — `describe('…', { skip:
  skipWithoutDatabase }, …)`. Use it rather than spelling the check again: the
  message names the two commands that make the tests runnable, and half the
  suite telling you a different way to run the other half is the failure this
  prevents.

## Comments

A comment says why the code is the way it is, never what it does. If the code
or a name already says it, leave the comment out.

- No history. Don't write "used to", "no longer", "any more", "now", "before
  this" or "the fix": a comment describes the code as it stands, and what it
  replaced goes in the commit message or the PR.
- No counts of callers or copies ("four places now"). They go stale the
  moment someone adds one.
- Keep it to a line or two. A comment that needs a paragraph usually means a
  name or a function should be clearer.
- The exception is the reason behind a surprising decision, where a measured
  result is the justification — a provider's behaviour, a failure that was
  observed. State the finding, with the date if it can change, in a few
  sentences.
- A scheduled removal (`Delete after <date>, once …`) is welcome: it says
  when the code stops being needed.
- A comment that points at another file or folder names it as it is now. When
  a rename moves one, search for the old name in comments too.
