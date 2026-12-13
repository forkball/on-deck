# On Deck

A media log and recommendation app. You keep a log across four media types —
movies, TV, books and games — rate and annotate what you've finished, follow
other people, and read an activity feed of what they've logged.

On top of that log it generates recommendations: a shortlist built from your
taste profile (optionally pooled with friends' for a group pick), and a
once-a-day "lucky" draw of a single title. Generation runs as a queued
background job, so the page reports real stages rather than blocking.

Existing libraries can be imported rather than re-entered: a Letterboxd export
(.zip), a Goodreads CSV, or a linked Steam account. Imports are staged — rows
are matched against the catalogs in the background, then you review the
uncertain matches, conflicts and duplicates before anything is written to your
log.

Metadata comes from TMDB (movies, TV), Google Books with an Open Library
fallback (books), and IGDB (games); recommendations and taste-profile summaries
come from the Anthropic API.

This README points at the files that hold each fact rather than repeating
them, so it has nothing to fall behind. `test/readme.test.ts` checks that every
script, path and CI job it does name still exists.

## Requirements

Node at the version in `package.json`'s `engines`, and Docker for the local
Postgres in `docker-compose.yml`.

## Setup

```sh
npm i                   # also installs the pre-commit hook
cp .env.example .env    # then fill it in — see below
npm run db:up           # starts Postgres in Docker
npm run db:migrate      # applies pending migrations
npm run dev
```

`.env.example` is the record of which variables the app needs, with a comment
on each saying what it is, where to get it, and what stops working without it.

Point `DATABASE_URL` at the local container, never the hosted database: every
process runs a worker that claims recommendation jobs from the queue, so a
local server pointed at production will execute real users' jobs.

## Before you push

CI (`.github/workflows/ci.yml`) runs a job called `verify`, and `main` only
accepts a pull request once it passes. The steps in that job are the definition
of done; run them locally first:

```sh
npm run format
npm run lint
npm run typecheck
npm test                # with the database up, or the database tests skip
```

- The pre-commit hook (`simple-git-hooks` and `lint-staged`, configured in
  `package.json`) lints and formats staged files. Typecheck and tests are left to
  you and CI.
- Database-backed tests skip themselves unless `DATABASE_URL` is set, so the
  suite runs with no Postgres but covers less. CI always runs them.
- `npm run typecheck` is `tsc`, then `scripts/check-browser-bundle.ts` (no client
  entry may import server code), then `knip` (no unused exports or files).
- Every other script is in `package.json`, which is the list.

## Style and lint

- `.oxfmtrc.json` configures `oxfmt` and says why each file it skips is skipped.
- `.oxlintrc.json` configures `oxlint`, run with type information. Rules that
  are off say why beside them; a rule turned off for one line says why on that
  line.

`.git-blame-ignore-revs` lists the commit that reformatted the tree, so blame
skips lines it only rewrapped:

```sh
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

## Layout

`AGENTS.md` holds the full contract — which directory owns what, and why the
boundaries sit where they do. In brief:

- `app/routes.ts` defines the routes; `app/router.ts` wires them to controllers
- `app/actions/` holds controllers and the pages they own
- `app/mediaTypes.ts` is the media-type registry: the per-type nouns, copy,
  status verbs and href builders that keep the four types consistent
- `app/data/` holds persistence and the services on it — `app/data/catalog/` for
  the metadata providers, `app/data/imports/` for the staged importers,
  `app/data/recommendations/` for the generation pipeline
- `app/browser/` is code that reaches the browser; `app/ui/` is server-rendered
  UI. The split is enforced by the bundle check, not by convention
- `db/` holds migrations, `public/` static files served from the app root

## Deployment (Fly.io)

The app is a plain long-running Node server (`server.ts`) with no build
step — it runs TypeScript directly at runtime via `remix/node-tsx` — so the
`Dockerfile` just installs production dependencies and starts it.

Pushing to `main` deploys: the `deploy` job in `.github/workflows/ci.yml` runs
once `verify` passes. Don't deploy by hand with `fly deploy` — that ships
without any of the checks.

Migrations are a deploy step, not a boot step: `release_command` in `fly.toml`
runs once per deploy. Booting deliberately doesn't migrate — the app runs on
more than one machine, so migrating from there meant every machine racing to
apply the same migration on every boot.

The `main` ruleset requires the `verify` check by name. Renaming that job
without editing the rule leaves every pull request waiting on a check that
never reports, so change both together.

### First-time setup

```sh
fly auth login
fly launch --no-deploy   # rename the app in fly.toml first if "on-deck" is taken
fly secrets set NAME=value ...
```

The secrets are the variables in `.env.example`. Production's `DATABASE_URL` is
the hosted database — the one `.env.example` keeps locally under
`PRODUCTION_DATABASE_URL` — and `CANONICAL_HOST` waits for the custom domain
below. After that, deploys come from CI.

### Custom domain

The domain is Fly and DNS configuration plus one secret; nothing in the code
names its own host:

```sh
fly certs add <domain>
fly certs add www.<domain>
fly ips list             # A/AAAA for the apex; www is a CNAME to <app>.fly.dev
fly certs show <domain>  # wait for "Issued"
fly secrets set CANONICAL_HOST=<domain>
```

`CANONICAL_HOST` turns on `app/middleware/canonicalHost.ts`, which 308s
`*.fly.dev` and `www.` to the bare domain. Set it only after the certificate is
issued — before that it redirects everyone to an address that can't serve them.
Existing sessions don't carry over (the cookie is host-only), so everyone signs
in once more after the switch.
