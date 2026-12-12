import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { ImportPicker } from '../../../../browser/import-picker.tsx'
import { InPlaceForms } from '../../../../browser/in-place-forms.tsx'
import { LazyList } from '../../../../browser/lazy-list.tsx'
import type { LastAction, ReviewModel, ReviewRow } from '../../../../data/imports/review.ts'
import { REVIEW_REASONS, reasonGroup } from '../../../../data/imports/classify.ts'
import type { ImportBatch } from '../../../../data/schema.ts'
import { mediaTypeUiFor } from '../../../../mediaTypes.ts'
import type { MediaType } from '../../../../data/mediaItems.ts'
import { routes } from '../../../../routes.ts'
import { Page } from '../../../../ui/components/page.tsx'
import { Collapsible } from '../../../../ui/shared/collapsible.tsx'
import { count } from '../../../../ui/shared/count.ts'
import { Field } from '../../../../ui/shared/field.tsx'
import { Button, Link, TextInput } from '../../../../ui/shared/form-controls.tsx'
import { card, CARD_HEADING } from '../../../../ui/shared/card.ts'
import { groupAnchor, nextAnchors } from './anchors.ts'
import { AnsweredList } from './answered-list.tsx'
import { ConflictCard } from './conflict-card.tsx'
import { acceptedBy, bulkFor, ReviewDrawer } from './drawer.tsx'
import { DuplicateCard } from './duplicate-card.tsx'
import { NotFoundCard } from './not-found-card.tsx'
import { UncertainCard } from './uncertain-card.tsx'

export interface ImportReviewPageProps {
  displayName: string
  batch: ImportBatch
  model: ReviewModel
  saved?: boolean
  // Offer the Letterboxd diary feed after saving.
  offerFeed?: boolean
  reviewsOnly?: boolean
  error?: string
}

// Placeholder for a row id in the hrefs handed to the picker.
const ROW_TOKEN = '__row__'

// Every row is rendered; LazyList hides the tail until you scroll to it.
const CONFLICTS_VISIBLE = 10
const ROWS_VISIBLE = 25

function Flag(handle: Handle<{ title: string; count: number; children?: RemixNode }>) {
  return () => {
    const { title, count, children } = handle.props

    return (
      <section
        mix={css({
          ...card({ tone: 'notice' }),
          marginBottom: '18px',
        })}
      >
        <h2 mix={css({ margin: '0 0 4px' })}>
          {title} <span mix={css({ color: 'var(--muted)', fontSize: '14px' })}>({count})</span>
        </h2>
        {children}
      </section>
    )
  }
}

function leftOutReason(state: string): string {
  if (state === 'not_found') return 'not found in the catalog'
  if (state === 'skipped') return 'you left it out'
  return 'held back as a duplicate'
}

const savedListStyle = css({ margin: 0, paddingLeft: '18px', fontSize: '14px' })

// A section stays once all its cards are answered: its answered list is where
// an answer gets changed.
function reviewGroups(model: ReviewModel, singular: string, plural: string) {
  return REVIEW_REASONS.map((key) => ({
    key,
    ...reasonGroup(key, singular, plural),
    entries: backFirst(
      model.uncertain.filter(({ row }) => row.reason === key),
      model.last,
    ),
  })).filter((group) => group.entries.length > 0 || model.answered[group.key].length > 0)
}

// A card that was just put back leads its section, so "Show it" always finds it.
function backFirst(entries: ReviewRow[], last: LastAction | null): ReviewRow[] {
  if (last?.kind !== 'back') return entries
  const back = new Set(last.rows.map((row) => row.id))
  return [...entries.filter(({ row }) => back.has(row.id)), ...entries.filter(({ row }) => !back.has(row.id))]
}

export function ImportReviewPage(handle: Handle<ImportReviewPageProps>) {
  return () => {
    const { displayName, batch, model, saved, offerFeed, reviewsOnly, error } = handle.props
    const { counts, header } = model
    const { singular, plural, pastParticiple, hrefs } = mediaTypeUiFor(batch.media_type as MediaType)
    const batchId = batch.id
    const uncertainGroups = reviewGroups(model, singular, plural)
    const notFound = backFirst(model.notFound, model.last)
    const next = nextAnchors([...uncertainGroups.flatMap((group) => group.entries), ...notFound])
    return (
      <Page title="Review your import" width="wide" displayName={displayName}>
        {saved ? (
          <>
            <h1>Saved {count(counts.save, singular, plural)} to your log</h1>
            <p mix={css({ color: 'var(--success)' })}>They're in your log now.</p>
            <ul mix={css({ color: 'var(--soft)' })}>
              <li>{model.confidentCount} matched without help</li>
              {model.confirmedCount > 0 && <li>{model.confirmedCount} you checked or picked</li>}
              {model.uncertain.length > 0 && (
                <li>{model.uncertain.length} saved as we matched them, unchecked</li>
              )}
              {counts.unchanged > 0 && <li>{counts.unchanged} already in your log and left as they were</li>}
              {counts.leftOut > 0 && <li>{counts.leftOut} left out</li>}
            </ul>

            {/* Named, with a link to each, so a wrong match can still be fixed. */}
            {model.uncertain.length > 0 && (
              <Collapsible summary={`The ${model.uncertain.length} saved as we matched them`} boxed>
                <p mix={css({ fontSize: '13px', color: 'var(--muted)', margin: '0 0 8px' })}>
                  We weren't sure about these. If one is the wrong {singular}, open it, remove it from your
                  log, and log the right one.
                </p>
                <ul mix={savedListStyle}>
                  {model.uncertain.map(({ row, item }) => (
                    <li key={row.id} mix={css({ marginBottom: '4px' })}>
                      {item ? (
                        <Link href={hrefs.show(item.id)}>
                          {item.title} {item.releaseYear ?? ''}
                        </Link>
                      ) : (
                        row.title
                      )}
                    </li>
                  ))}
                </ul>
              </Collapsible>
            )}
            {model.leftOutRows.length > 0 && (
              <Collapsible summary={`The ${model.leftOutRows.length} left out`} boxed>
                <ul mix={savedListStyle}>
                  {model.leftOutRows.map((row) => (
                    <li key={row.id} mix={css({ marginBottom: '4px' })}>
                      {row.title} {row.year ?? ''}{' '}
                      <span mix={css({ color: 'var(--muted)' })}>· {leftOutReason(row.state)}</span>
                    </li>
                  ))}
                </ul>
              </Collapsible>
            )}
            <p>
              <Link href={routes.profile.watched.href()}>See my log</Link>
              {' · '}
              <Link href={routes.profile.import.href()}>Import something else</Link>
            </p>

            {/* An export is a snapshot; the feed keeps it current. Offered, not done for them. */}
            {offerFeed && (
              <section mix={css({ ...card(), marginTop: '24px' })}>
                <h2 mix={css(CARD_HEADING)}>Keep it up to date?</h2>
                <p mix={css({ fontSize: '13px', color: 'var(--soft)', marginTop: 0 })}>
                  This file is a snapshot. Connect your diary and what you log on Letterboxd from here on
                  follows on its own.
                </p>
                <form
                  method="post"
                  action={routes.profile.letterboxd.connect.href()}
                  mix={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px' })}
                >
                  <Field
                    label="Letterboxd username"
                    hint="The last part of your profile URL — letterboxd.com/yourname/"
                  >
                    <TextInput name="username" placeholder="yourname" autocomplete="off" spellcheck={false} />
                  </Field>
                  <Button type="submit">Connect</Button>
                </form>
              </section>
            )}
          </>
        ) : (
          <>
            {/* One wrapper, so the drawer keeps its position (and open state) across reloads. */}
            <div>
              <h1>Review before saving</h1>
              {error ? <p mix={css({ color: 'var(--danger)' })}>{error}</p> : null}
              <p mix={css({ fontSize: '15px', margin: '0 0 4px' })}>
                {counts.total} rows.{' '}
                {header.alreadyLogged > 0 && `${header.alreadyLogged} already in your log, `}
                <b mix={css({ fontWeight: 400 })}>{model.confidentCount} matched cleanly</b>
                {header.answered > 0 && `, ${header.answered} answered`}
                {header.remembered > 0 && `, ${header.remembered} answered as last time`},{' '}
                {model.uncertain.length} worth a look, and {model.notFound.length} we couldn't find.
              </p>
              {reviewsOnly && (
                <p
                  mix={css({
                    fontSize: '13px',
                    ...card({ padding: 'tight', tone: 'attention' }),
                    color: 'var(--attention-ink)',
                    margin: '0 0 16px',
                  })}
                >
                  This is only the films you reviewed — <b mix={css({ fontWeight: 600 })}>reviews.csv</b>{' '}
                  carries nothing about the rest of what you've watched. Upload the whole export zip instead
                  if you want your full history.
                </p>
              )}
              {(model.conflicts.length > 0 || model.duplicates.length > 0) && (
                <p mix={css({ fontSize: '13px', color: 'var(--accent)', marginBottom: '20px' })}>
                  The decisions below would change or drop something you already have.
                </p>
              )}

              {model.conflicts.length > 0 && (
                <Flag title="Already in your log" count={model.conflicts.length}>
                  <p mix={css({ fontSize: '14px', color: 'var(--soft)', margin: '0 0 12px' })}>
                    You've logged these before, and the import disagrees. Rows matching what you already have
                    aren't listed — there's nothing to decide.
                  </p>
                  <form
                    method="post"
                    action={routes.profile.imports.conflicts.href({ batchId })}
                    data-in-place
                    mix={css({
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      marginBottom: '14px',
                    })}
                  >
                    <span mix={css({ fontSize: '13px', color: 'var(--muted)' })}>
                      For all {model.conflicts.length}
                    </span>
                    <Button
                      type="submit"
                      name="choice"
                      value="keep"
                      variant={batch.conflict_choice === 'keep' ? 'primary' : 'default'}
                    >
                      Keep what's on On Deck
                    </Button>
                    <Button
                      type="submit"
                      name="choice"
                      value="take"
                      variant={batch.conflict_choice === 'take' ? 'primary' : 'default'}
                    >
                      Take the import
                    </Button>
                  </form>
                  <div id="import-conflicts">
                    {model.conflicts.map((entry) => (
                      <ConflictCard
                        key={entry.row.id}
                        batchId={batchId}
                        entry={entry}
                        pastParticiple={pastParticiple}
                      />
                    ))}
                  </div>
                  <LazyList listId="import-conflicts" initial={CONFLICTS_VISIBLE} step={CONFLICTS_VISIBLE} />
                  <p mix={css({ fontSize: '13px', color: 'var(--muted)', margin: '10px 0 0' })}>
                    Only the fields that differ are highlighted.
                  </p>
                </Flag>
              )}

              {model.duplicates.length > 0 && (
                <Flag title={`Two rows, one ${singular}`} count={model.duplicates.length}>
                  <p mix={css({ fontSize: '14px', color: 'var(--soft)', margin: '0 0 12px' })}>
                    Two rows landed on the same {singular}, and your log keeps one entry per {singular}.
                    Usually that means they're two different {plural} sharing a name and one row matched
                    wrong.
                  </p>
                  {model.duplicates.map((entry, i) => (
                    <DuplicateCard
                      key={`${entry.item.id}-${i}`}
                      batchId={batchId}
                      entry={entry}
                      singular={singular}
                      plural={plural}
                      pastParticiple={pastParticiple}
                    />
                  ))}
                  <p mix={css({ fontSize: '13px', color: 'var(--muted)', margin: '10px 0 0' })}>
                    Until you decide, the weaker match of each pair is held back rather than overwriting the
                    other.
                  </p>
                </Flag>
              )}

              {uncertainGroups.length > 0 && (
                <>
                  <h2>
                    Worth a look{' '}
                    <span mix={css({ color: 'var(--muted)', fontSize: '14px' })}>
                      ({model.uncertain.length})
                    </span>
                  </h2>
                  <p mix={css({ fontSize: '13px', color: 'var(--muted)', marginBottom: '10px' })}>
                    Least certain first. These save as matched unless you say otherwise. Leave out keeps one
                    out of your log; your file isn't changed.
                  </p>
                  {uncertainGroups.map((group) => (
                    <section
                      key={group.key}
                      id={groupAnchor(group.key)}
                      mix={css({ marginBottom: '18px', scrollMarginTop: '12px' })}
                    >
                      <h3 mix={css({ margin: '14px 0 2px', fontSize: '16px' })}>
                        {group.title}{' '}
                        <span mix={css({ color: 'var(--muted)', fontSize: '13px', fontWeight: 400 })}>
                          ({group.entries.length})
                        </span>
                      </h3>
                      {group.blurb && (
                        <p mix={css({ fontSize: '13px', color: 'var(--muted)', margin: '0 0 8px' })}>
                          {group.blurb}
                        </p>
                      )}
                      <AnsweredList
                        batchId={batchId}
                        section={group.key}
                        entries={model.answered[group.key]}
                        pastParticiple={pastParticiple}
                        accepted={group.entries.length === 0 ? acceptedBy(group.key, model) : null}
                      />
                      <div id={`import-uncertain-${group.key}`}>
                        {group.entries.map((entry) => (
                          <UncertainCard
                            key={entry.row.id}
                            batchId={batchId}
                            entry={entry}
                            pastParticiple={pastParticiple}
                            next={next.get(entry.row.id)}
                          />
                        ))}
                      </div>
                      <LazyList
                        listId={`import-uncertain-${group.key}`}
                        initial={ROWS_VISIBLE}
                        step={ROWS_VISIBLE}
                      />
                    </section>
                  ))}
                </>
              )}

              {(model.notFound.length > 0 || model.answered.not_found.length > 0) && (
                <>
                  <hr />
                  <h2 id={groupAnchor('not_found')} mix={css({ scrollMarginTop: '12px' })}>
                    Couldn't find{' '}
                    <span mix={css({ color: 'var(--muted)', fontSize: '14px' })}>
                      ({model.notFound.length})
                    </span>
                  </h2>
                  <p mix={css({ fontSize: '13px', color: 'var(--muted)', marginBottom: '10px' })}>
                    No catalog result under that name. <b>These won't be saved</b> unless you track them down.
                  </p>
                  <AnsweredList
                    batchId={batchId}
                    section="not_found"
                    entries={model.answered.not_found}
                    pastParticiple={pastParticiple}
                  />
                  <div id="import-not-found">
                    {notFound.map(({ row }) => (
                      <NotFoundCard key={row.id} batchId={batchId} row={row} next={next.get(row.id)} />
                    ))}
                  </div>
                  <LazyList listId="import-not-found" initial={ROWS_VISIBLE} step={ROWS_VISIBLE} />
                </>
              )}
            </div>

            <ReviewDrawer
              batchId={batchId}
              last={model.last}
              sections={model.sections.map((section) => ({
                ...section,
                title:
                  section.key === 'not_found'
                    ? "Couldn't find"
                    : reasonGroup(section.key, singular, plural).title,
                href: `#${groupAnchor(section.key)}`,
                bulk: bulkFor(section.key, model),
              }))}
              unchecked={model.uncertain.length}
              leftOut={counts.leftOut}
              save={counts.save}
              singular={singular}
              plural={plural}
            />

            <InPlaceForms />
            <ImportPicker
              candidatesTemplate={routes.profile.imports.candidates.href({ batchId, rowId: ROW_TOKEN })}
              resolveTemplate={routes.profile.imports.resolve.href({ batchId, rowId: ROW_TOKEN })}
              rowToken={ROW_TOKEN}
            />
          </>
        )}
      </Page>
    )
  }
}
