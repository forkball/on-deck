# On Deck Agent Guide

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
step: `format:check` (oxfmt), then `typecheck`, then the tests. `npm run format`
fixes formatting.

`npm run typecheck` fails on more than types:

- **Bundling.** `scripts/check-browser-bundle.ts` compiles every module under
  `app/browser` and `app/ui/shared` through the real asset server, and fails if
  one can't be bundled for the browser (see Browser and server below).
- **Dead code.** `tsc` with `noUnusedLocals` on an import or variable nothing
  reads, and `knip` (`knip.json`) on an export nothing imports. An export only
  its own file uses is allowed. Delete what they find rather than silencing it;
  the one exception is something used in a way an import checker can't see — a
  table read only by name in raw SQL — which takes `/** @public */` and a
  comment saying why.
- **Copied code.** `jscpd` (`.jscpd.json`) on any block of 8 or more lines
  repeated across `app/` or `scripts/`. Don't raise its thresholds or exclude a
  file to get past it: fold the copy into one shared piece (see Duplication
  below). It only catches a copy after it is written, so search for the shared
  piece first.

Database-backed tests skip unless `DATABASE_URL` is set, so `npm run check`
can pass with them unrun. CI runs them against Postgres. A change that touches
`app/data`, a controller or a migration needs them run locally first: `npm run
db:up && npm run db:migrate` with Docker, or any Postgres 17 with
`DATABASE_URL` pointed at it. Say which you ran when you report a change as
tested. Every database-backed test file skips on `skipWithoutDatabase` from
`test/support/db.ts` (`describe('…', { skip: skipWithoutDatabase }, …)`), so
the whole suite names one way to run them; don't spell the check again.

Work handed to another agent or session is not checked until you check it.
Its report of what passed is a claim: run `npm run check` on its branch
yourself before opening or merging its pull request, and read its diff for
anything its summary leaves out.

## Building Features

Refer to ./.agents/skills/remix/SKILL.md

## Layout

File names are kebab-case under `app/actions`, `app/ui` and `app/browser`, and
camelCase under `app/data` and `app/middleware`: route-area files are named
after the URL segment they serve, data and middleware modules after the export
they carry. Each module's header comment says how it works; this section says
where things are and the rules that reach across modules.

- `app/routes.ts` is the route contract; `app/router.ts` wires routes to
  controllers.
- `app/mediaTypes.ts` is the media-type registry: parsing (`parseMediaType`)
  and the per-type table of nouns, copy, status verbs and href builders
  (`MEDIA_TYPE_UI`). The list of types is `MEDIA_TYPES` in `data/schema.ts`.
  Code holding a type off a database row uses `mediaTypeUiFor`, since row types
  widen the column to `string`.
- `app/interactionStatus.ts` is the status vocabulary (`want_to_consume`,
  `in_progress`, `consumed`, `not_interested`): parsing, per-type labels, badge
  colours.
- `app/assets.ts` is the server-side asset pipeline.
- `app/actions/` holds controllers and the pages they own (see Route Ownership).
- `app/browser/` is the code that reaches the browser: one module per
  `clientEntry`, plus `app/browser/shared/` for code shared between client
  entries.
- `app/ui/` is server-rendered UI shared across route areas: `components/` for
  pieces, `pages/` for whole pages more than one route area renders, `shared/`
  for the primitives rendered on both sides.
- `app/middleware/` is the request lifecycle. `stack.ts` is the router's
  middleware list, kept out of `router.ts` so `context.ts` can derive the action
  context types from it without a cycle.
- `app/data/` is persistence and the services built on it:
  - root: `db`, `schema`, `mediaItems`, `mediaMetadata`, `users`, `follows`,
    `notifications`, `feed`, `mediaSummary`, `watchProviders`, `watchRegion`,
    `titles`, `mail`
  - `catalog/`: the external metadata providers behind `CatalogProvider`
    (`provider.ts` is the registry), and book search's grouping of editions and
    comic series
  - `imports/`: the Letterboxd, Goodreads and Steam importers, staged as a batch
    the member reviews before it is saved
  - `recommendations/`: the generation pipeline and the daily lucky pick
  - `profileTitles/`: the credits a member earns and wears as a title
  - `featureFlags/`: gating a feature by member
  - `passwordResets/`: "Forgot your password?"
- `db/` holds migrations; `public/` static files served from the app root.

### Browser and server

The `app/browser` / `app/ui` split is browser versus server. Only
`app/ui/shared/` may be imported by a client entry: keep it free of anything
that reaches routes, the media-type registry or `app/data`, which are what
make the rest of `app/ui` unbundlable. `allowFiles` in `app/assets.ts` enforces
this over the whole transitive import graph and fails closed: a client entry
that reaches server code answers `IMPORT_NOT_ALLOWED`. Widening that list is
what makes a directory reachable from the browser; the directory name does
nothing on its own.

A server module importing a client entry (`nav.tsx` rendering
`<NotificationBell/>`) is how one gets placed on a page. The reverse — a client
entry importing server UI — is not allowed, and neither is server code
importing anything from `app/browser/` that is not a client entry.

## Route Ownership

- Start from `app/routes.ts` and map each route to the narrowest owner on disk.
- Top-level route actions go in `app/actions/controller.tsx`; a nested route map
  that needs its own actions or middleware gets
  `app/actions/<route-key>/controller.tsx`.
- A page one controller renders lives beside it (`app/actions/profile/page.tsx`).
  A page rendered by more than one route area goes in `app/ui/pages/`.
- A feature's routes live under one folder named for it, with a subfolder per
  source or step, not as sibling folders of the area around it: everything
  import-related is under `app/actions/profile/imports/`. A folder is named for
  what it holds. Folder names are on-disk only; URLs come from `routes.ts`.
- The admin area (`/admin`, `app/actions/admin/`) is for `users.is_admin` only.
  Every controller under it lists `requireAdmin` after `requireAuth`, which
  answers 404, so to anyone else it isn't there. Admins are made at
  `/admin/admins`; `scripts/set-admin.ts` is for the first. Admin pages share
  `admin-styles`, `outcome` (a form post's notice or error, shown as a toast),
  `member-field` and `delete-form` from `app/actions/admin/`.
- A feature behind a flag: its controller lists `requireFeature(key)` after
  `requireAuth` (404 to anyone it is off for), and anything else asks
  `isFeatureEnabled(db, key, user)`. Flags are defined in
  `data/featureFlags/catalog.ts` and set at `/admin/flags`; admin opens no flag
  by itself. Shipping a flagged feature means deleting its checks and its
  catalog entry. Flag state is deleted only by `db/retire-flags.ts`, which every
  release runs. Read a definition through `flagDefinition`: indexing an empty
  `FEATURE_FLAGS` typechecks to `never`.

## Build-Out Notes

- **Duplication** becomes a component or a function, not a copy. The second
  time something would be written out — markup, a look, a lookup table, a
  helper — extract it and have both places use it: a component if it renders, a
  function if it computes something or returns styles (`card()`). Search first:
  most of what a page needs is already `Page`, the form controls, `card()`,
  `MEDIA_TYPE_UI` or a module under `app/data`. A near-copy that differs in one
  detail is still a copy; give the shared piece an option for the difference.
  It goes in the narrowest owner every user can reach — beside them in one route
  area, `app/ui/components` across several, `app/ui/shared` when a client entry
  needs it too. When a change touches an existing copy, fold it into the shared
  piece in the same change.
- A module past about 500 lines usually holds several things. Split it by what
  each piece is before adding to it, as `profile/imports/review/` is one file
  per card. A table of data (`profileTitles/catalog.ts`) is the exception.
- Name a directory for what is in it — no `lib/`, `utils/` or `components/`
  dumping grounds. If you can't name it, the grouping is probably wrong.
- Rules go in database-free modules (`imports/classify`, `imports/review`,
  `recommendations/exclusions`, `featureFlags/rollout`, `profileTitles/catalog`),
  so they are tested directly whether or not the database tests run.
- Every comparison of a title or a person's name goes through `data/titles.ts`;
  a title rule found anywhere else belongs there. It imports nothing, so a
  script can use it without the database pool.
  `test/title-rules-corpus.test.ts` runs every caller over one corpus.
- `media_items` rows are shared by everyone who logged that work, so rewriting
  one changes other people's logs: `rematchMediaItem` is admin-only for that
  reason. A member correcting a match for themselves goes through the import
  review (`repointRow`), which leaves the catalog alone.
- Every login is written by `logIn` in `middleware/auth.ts`; don't set the
  session's `auth` by hand, or the cookie won't verify. Every password change
  goes through `replaceUserPassword`, which logs out every other device.
- Email links are built from `APP_URL` (`data/mail.ts`), never from the
  request.
- An import page shows the message of an `ImportError` only, and a
  recommendation run that of a `GenerationError` only; anything else thrown is
  logged and the page shows a generic line.
- Every date on a page is formatted by `app/ui/components/dates.ts`
  (`formatDay`, `formatDayRange`), pinned to `en-GB` and UTC. Don't call
  `toLocaleDateString` or `Intl.DateTimeFormat` anywhere else, and don't pass
  `undefined` for a locale: on the server that means the server's locale, not
  the viewer's.
- A page with a tab per media type takes the member's order
  (`parseMediaOrder`, `users.media_order`) as `order` on
  `MediaTabs`/`MediaTabLinks`, and opens on its first entry when the URL names
  no type (`openingMediaType`, or `openingTab` for tabs that aren't types).
  `DEFAULT_MEDIA_TYPE` is only the fallback for a form post that names none, so
  a link meaning a particular type names it.
- Every page renders through `Page` (`app/ui/components/page.tsx`), which owns
  the nav, the column width, the back link and the `<h1>`. Don't lay out
  `<Document>`/`<Nav>`/`<main>` by hand.
- Every visible control renders through `app/ui/shared/form-controls.tsx`, with
  a `variant` for its look rather than a class string. A text control is named
  by a `Field` (`labelHidden` when the page already says what it is).
  Checkboxes and radios come only as `CheckboxOption`/`RadioOption`, inside a
  `ChoiceGroup` when several answer one question. `test/form-controls.test.tsx`
  fails on a raw `<button>`, `<input>`, `<select>`, `<textarea>`, `<a>` or
  `<label>` anywhere else, and lists the exceptions with their reasons. A call
  site's `mix` is for layout; a different look is a new variant in
  `public/app.css`.
- UIkit (`public/vendor/uikit`, CSS only) is in the `uikit` cascade layer,
  below `rmx`, the layer `css()` writes into: weakest to strongest, UIkit, then
  `css()`, then `app.css` (unlayered). Avoid UIkit classes that use
  `!important` (`uk-link-reset`, `uk-margin-*`, `uk-text-*`): an important
  declaration in a lower layer beats every later one. To upgrade UIkit, replace
  `uikit.min.css` from the npm package's `dist/css`.
- Every boxed surface — a panel, a row in a list, a notice — takes its frame
  from `card()` in `app/ui/shared/card.ts`, spread into the call site's own
  `css()`: `css({ ...card({ padding: 'row' }), display: 'flex' })`. `padding` is
  a step of the spacing scale (`app/ui/shared/spacing.ts`), `tone` is what the
  card is saying, `edge` a stripe in a media type's hue. A heading inside a card
  is `CARD_HEADING`. Chips, pills and poster placeholders are not cards.
- Colours come from the custom properties at the top of `public/app.css`, not
  hex literals at call sites. A media type's colour is
  `MEDIA_TYPE_UI[type].hue`, for marking a card or the `MediaTypeTag`; tabs stay
  one colour.
- A one-off script in `scripts/` (a backfill, a retag) is deleted once it has
  run in production, in its own change that says so. A script that stays has
  an `npm run` entry in `package.json`. `scripts/pool.ts` opens a script's
  database; don't build another.
- Tests live in `test/`, usually one file per module under test, and run on the
  node:test runner.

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
