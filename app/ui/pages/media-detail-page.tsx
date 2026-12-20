import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { MediaItem, UserMediaInteraction } from '../../data/schema.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { statusLabelsFor } from '../../interactionStatus.ts'
import { routes } from '../../routes.ts'
import { FrameForm } from '../../browser/frame-form.tsx'
import { Page } from '../components/page.tsx'
import { PencilIcon, PlusIcon, SparkleIcon } from '../components/trigger-icons.tsx'
import { ExpandableText } from '../components/expandable-text.tsx'
import { ImageCarousel } from '../components/image-carousel.tsx'
import { Modal } from '../components/modal.tsx'
import { NotesField } from '../components/notes-field.tsx'
import { MediaFacts } from '../components/media-facts.tsx'
import { CastList } from '../components/cast-list.tsx'
import { StatusSelect } from '../components/status-select.tsx'
import { WhereToWatch, type WhereToWatchProps } from '../components/where-to-watch.tsx'
import {
  TASTE_VERDICT_MODAL_ID,
  TasteVerdictPanel,
  type TasteVerdictProps,
} from '../components/taste-verdict.tsx'
import { BottomBar, BottomBarItem } from '../components/bottom-bar.tsx'
import { Collapsible } from '../shared/collapsible.tsx'
import { Field } from '../shared/field.tsx'
import { parseMediaMetadata } from '../../data/mediaMetadata.ts'
import { stripPublisherPromo } from '../../data/catalog/blurb.ts'
import { catalogPageFor } from '../../data/catalog/links.ts'
import { Rated, StarRatingInput } from '../components/star-rating.tsx'
import { backLinkFrom, withReturnTo } from '../back-link.ts'
import { Button, Link, TextInput } from '../shared/form-controls.tsx'
import { MediaTypeTag } from '../components/media-type-tag.tsx'
import { card, CARD_HEADING } from '../shared/card.ts'
import { Poster } from '../shared/poster.tsx'
import { PHONE } from '../shared/breakpoints.ts'

export interface MediaDetailPageProps {
  mediaType: ActiveMediaType
  item: MediaItem
  interaction: UserMediaInteraction | null
  from?: string
  displayName: string
  // Repointing a media_items row changes it for everyone who logged that work,
  // so the form is only offered to admins — see the rematch action in
  // actions/media-actions.tsx, which enforces it.
  canRematch?: boolean
  rematchError?: string
  rematched?: boolean
  merged?: boolean
  // Movies and TV only, and only once availability has been fetched.
  watch?: Omit<WhereToWatchProps, 'title' | 'returnTo'> | null
  // "Would you like it?". Left out once the title is logged: the member has
  // already decided about it.
  tasteVerdict?: Pick<TasteVerdictProps, 'verdict' | 'order' | 'error'> | null
}

// Shared by every media type's detail route. Everything type-specific comes
// from MEDIA_TYPE_UI.
export function MediaDetailPage(handle: Handle<MediaDetailPageProps>) {
  return () => {
    const {
      mediaType,
      item,
      interaction,
      from,
      displayName,
      canRematch,
      rematchError,
      rematched,
      merged,
      watch,
      tasteVerdict,
    } = handle.props
    const ui = MEDIA_TYPE_UI[mediaType]
    const metadata = parseMediaMetadata(item.metadata)
    const { releaseYear, posterUrl, overview, creator, creators, cast, tagline, images } = metadata
    const catalogPage = catalogPageFor(item)
    const showHref = ui.hrefs.show(item.id)
    const returnTo = from ? withReturnTo(showHref, from) : showHref
    const backLink = backLinkFrom(from)
    const logModalId = `edit-${mediaType}-${item.id}`
    const logLabel = interaction ? 'Edit log' : 'Log'
    const logIcon = interaction ? <PencilIcon /> : <PlusIcon />

    return (
      // No heading: the title sits beside the poster, in the layout below.
      <Page title={item.title} back={backLink} width="wide" displayName={displayName}>
        {rematched && (
          <p mix={css({ color: 'var(--success)' })}>
            {merged
              ? `Merged into the existing correct entry for this ${ui.itemNoun} — logs from everyone who had it under the wrong entry now live here too.`
              : `Updated to match the correct ${ui.itemNoun} on ${ui.catalogName}.`}
          </p>
        )}
        {/* The same shape for every medium on a wide screen: the poster with
              your log under it, beside the title and its overview, then one column of panels,
              each a card with its heading, in a fixed order, the taste verdict
              first. A phone has one column,
              and the head's wrappers step aside (display: contents) so their
              pieces can be reordered: poster, title and credits, the overview,
              your log, then the rest. One copy of each piece, in one DOM order,
              either way. */}
        <div
          mix={css({
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          })}
        >
          <div
            mix={css({
              display: 'grid',
              gridTemplateColumns: '220px minmax(0, 1fr)',
              gap: '24px',
              marginBottom: '8px',
              [PHONE]: { display: 'contents' },
            })}
          >
            {/* The poster with your log under it, so the log keeps its place
                however long the overview beside it runs. */}
            <div
              mix={css({
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                [PHONE]: { display: 'contents' },
              })}
            >
              <Poster
                src={posterUrl}
                size="detail"
                alt={`${item.title} poster`}
                emptyText="No poster available"
                mix={css({ [PHONE]: { order: 1 } })}
              />
              <div
                mix={css({
                  ...card(),
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px 16px',
                  // With nothing logged a phone has only the bottom bar's Log to
                  // offer, so the card steps aside and its sentence goes with it.
                  [PHONE]: interaction ? { order: 4 } : { display: 'contents' },
                })}
              >
                <div mix={css({ minWidth: 0, [PHONE]: interaction ? {} : { display: 'none' } })}>
                  {interaction ? (
                    <>
                      <p mix={css({ margin: 0 })}>
                        <strong>
                          {statusLabelsFor(mediaType)[interaction.status] ?? interaction.status}
                        </strong>
                      </p>
                      {(interaction.rating != null || interaction.disliked) && (
                        <p
                          mix={css({ display: 'flex', alignItems: 'center', gap: '8px', margin: '8px 0 0' })}
                        >
                          <Rated values={interaction} showValue />
                        </p>
                      )}
                      {interaction.notes && (
                        <p mix={css({ margin: '8px 0 0', fontStyle: 'italic' })}>"{interaction.notes}"</p>
                      )}
                    </>
                  ) : (
                    <p mix={css({ margin: 0, color: 'var(--soft)' })}>You haven't logged this one yet.</p>
                  )}
                </div>

                {/* Named in words rather than by an icon alone, beside the log
                    it acts on; a phone opens it from the bottom bar instead. */}
                <Modal phone="bar" id={logModalId} triggerLabel={logLabel} title={item.title}>
                  <form
                    id={`edit-${mediaType}-form-${item.id}`}
                    method="post"
                    action={
                      interaction
                        ? routes.interactions.update.href({ interactionId: String(interaction.id) })
                        : ui.hrefs.log(item.id)
                    }
                    mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
                  >
                    {interaction && <input type="hidden" name="_method" value="PUT" />}
                    <input type="hidden" name="return_to" value={returnTo} />
                    <Field label="Status">
                      <StatusSelect
                        mediaType={mediaType}
                        name="status"
                        defaultValue={interaction?.status ?? 'want_to_consume'}
                      />
                    </Field>
                    <div class="watched-only-fields" mix={css({ flexDirection: 'column', gap: '12px' })}>
                      <div>
                        <p mix={css({ margin: '0 0 4px' })}>Rating</p>
                        <StarRatingInput
                          name="rating"
                          idPrefix={`rating-${item.id}`}
                          defaultValue={interaction?.rating ?? null}
                          disliked={interaction?.disliked ?? null}
                        />
                      </div>
                      <NotesField defaultValue={interaction?.notes} />
                    </div>
                    <FrameForm />
                  </form>
                  {/* Delete left, save right — see media-log-edit-modal.tsx.
                    Delete only exists once something is logged, which is why
                    Save is pushed right with a margin rather than by
                    space-between: with nothing to delete it would otherwise
                    slide back to the left edge. */}
                  <div
                    mix={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      marginTop: '12px',
                    })}
                  >
                    {interaction && (
                      <form
                        method="post"
                        action={routes.interactions.destroy.href({ interactionId: String(interaction.id) })}
                      >
                        <input type="hidden" name="_method" value="DELETE" />
                        <input type="hidden" name="return_to" value={returnTo} />
                        <Button type="submit" variant="danger">
                          Delete log
                        </Button>
                        <FrameForm />
                      </form>
                    )}
                    <Button
                      type="submit"
                      variant="primary"
                      form={`edit-${mediaType}-form-${item.id}`}
                      mix={css({ marginLeft: 'auto' })}
                    >
                      {interaction ? 'Update' : 'Save'}
                    </Button>
                  </div>
                </Modal>
              </div>
            </div>
            <div
              mix={css({
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                minWidth: 0,
                [PHONE]: { display: 'contents' },
              })}
            >
              <div mix={css({ display: 'flex', flexDirection: 'column', gap: '8px', [PHONE]: { order: 2 } })}>
                <MediaTypeTag type={mediaType} />
                <h1 mix={css({ margin: '0 0 4px' })}>{item.title}</h1>
                {tagline && (
                  <p mix={css({ margin: 0, color: 'var(--soft)', fontStyle: 'italic' })}>{tagline}</p>
                )}
                {creator && (
                  <p mix={css({ margin: 0, color: 'var(--soft)' })}>
                    {/* Every name when there are several: a film's `creator` already
                        joins them, a book's is only the first. */}
                    {creators.length > 1 ? ui.creditLabelPlural : ui.creditLabel}:{' '}
                    <strong>{creators.length > 1 ? creators.join(', ') : creator}</strong>
                  </p>
                )}
              </div>
              {/* Straight under the credit: what the title is about is read
                  first, ahead of every panel. */}
              <div mix={css({ lineHeight: 1.55, '& p': { margin: 0 }, [PHONE]: { order: 3 } })}>
                {overview ? (
                  <ExpandableText
                    // Rows stored before the providers stripped jacket copy still
                    // carry it; stripping is idempotent, so doing it again on
                    // cleaned text changes nothing.
                    text={mediaType === 'book' ? stripPublisherPromo(overview) : overview}
                    id={`overview-${item.id}`}
                    markdown
                  />
                ) : (
                  <p mix={css({ color: 'var(--soft)' })}>No description available.</p>
                )}
              </div>
            </div>
          </div>
          {/* Everything after the head — on a phone, after your log.
                Spaced by its own gap, so none of the panels in it carry an
                outer margin: whichever comes first sits flush, in either
                layout. */}
          <div mix={css({ display: 'flex', flexDirection: 'column', gap: '16px', [PHONE]: { order: 5 } })}>
            {tasteVerdict && (
              <TasteVerdictPanel
                {...tasteVerdict}
                action={ui.hrefs.verdict(item.id)}
                returnTo={returnTo}
                mediaType={mediaType}
              />
            )}
            <MediaFacts
              mediaType={mediaType}
              title={item.title}
              metadata={metadata}
              catalogPage={catalogPage}
            />
            <CastList cast={cast} />
            {watch && <WhereToWatch {...watch} title={item.title} returnTo={returnTo} />}
            {images.length > 0 && (
              <section mix={css(card())}>
                <h2 mix={css(CARD_HEADING)}>Screenshots</h2>
                <ImageCarousel images={images} title={item.title} id={`stills-${item.id}`} />
              </section>
            )}
            {canRematch && (
              <div mix={css({ color: 'var(--soft)' })}>
                {/* Held open when the last attempt failed: collapsing would hide
                  both the error and the field it refers to, leaving the page
                  looking like nothing happened. */}
                <Collapsible summary={`Wrong ${ui.itemNoun}?`} open={Boolean(rematchError)}>
                  <form
                    method="post"
                    action={ui.hrefs.rematch(item.id)}
                    mix={css({
                      display: 'flex',
                      gap: '8px',
                      marginTop: '8px',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                    })}
                  >
                    <input type="hidden" name="return_to" value={returnTo} />
                    <Field
                      label={`${ui.catalogName} link`}
                      labelHidden
                      mix={css({ flex: '1 1 240px', width: 'auto' })}
                    >
                      <TextInput name="catalog_link" placeholder={ui.rematchPlaceholder} />
                    </Field>
                    <Button type="submit">Fix match</Button>
                  </form>
                  <p mix={css({ margin: '8px 0 0', fontSize: '13px' })}>
                    <Link href={ui.catalogSearchUrl(item.title, releaseYear)} external>
                      Look up "{item.title}" on {ui.catalogName}
                    </Link>
                  </p>
                  <p mix={css({ margin: '8px 0 0', fontSize: '13px' })}>
                    This entry is shared: fixing the match repoints it for everyone who logged this{' '}
                    {ui.itemNoun}.
                  </p>
                  {rematchError && (
                    <p mix={css({ color: 'var(--danger)', margin: '8px 0 0' })}>{rematchError}</p>
                  )}
                </Collapsible>
              </div>
            )}
          </div>
        </div>
        <BottomBar>
          <BottomBarItem for={logModalId} icon={logIcon} label={logLabel} />
          {tasteVerdict && (
            <BottomBarItem for={TASTE_VERDICT_MODAL_ID} icon={<SparkleIcon />} label="Would I like it?" />
          )}
        </BottomBar>
      </Page>
    )
  }
}
