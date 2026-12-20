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
import { PosterLightbox } from '../components/poster-lightbox.tsx'
import { NotesField } from '../components/notes-field.tsx'
import { hasMediaFacts, MediaFacts, releaseYears } from '../components/media-facts.tsx'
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
    const { releaseYear, posterUrl, overview, creator, creators, cast, images } = metadata
    const years = releaseYears(metadata)
    const catalogPage = catalogPageFor(item)
    const showHref = ui.hrefs.show(item.id)
    const returnTo = from ? withReturnTo(showHref, from) : showHref
    const backLink = backLinkFrom(from)
    const logModalId = `edit-${mediaType}-${item.id}`
    const factsProps = { mediaType, title: item.title, metadata, catalogPage }
    const panelCount = [hasMediaFacts(factsProps), cast.length > 0, watch].filter(Boolean).length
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
        {/* The same shape for every medium, in one DOM order that is also the
              phone's: the poster beside the title and its overview, then
              the taste verdict while nothing is logged, your log across the
              width, then the panels — each a card with its heading — in two
              columns, and the screenshots across the width again. */}
        <div mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}>
          <div
            mix={css({
              display: 'grid',
              gridTemplateColumns: '180px minmax(0, 1fr)',
              alignItems: 'start',
              gap: '24px',
              marginBottom: '8px',
              [PHONE]: { gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', marginBottom: 0 },
            })}
          >
            <PosterLightbox
              id={`poster-${item.id}`}
              boxId={`poster-box-${item.id}`}
              src={posterUrl}
              title={item.title}
            />
            <div mix={css({ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 })}>
              <div mix={css({ display: 'flex', flexDirection: 'column', gap: '8px' })}>
                <h1 mix={css({ margin: 0 })}>{item.title}</h1>
                {/* Title, year, creator, then the description: the order a work
                    is asked about. What kind of thing it is rides with the
                    year, quieter. */}
                <p
                  mix={css({
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '4px 12px',
                    margin: 0,
                    fontSize: '18px',
                    color: 'var(--soft)',
                  })}
                >
                  {years && <span>{years}</span>}
                  <MediaTypeTag type={mediaType} />
                </p>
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
                  first, ahead of every panel. Cut level with the poster, so the
                  head stays as tall as the poster and the cards start under it. */}
              <div mix={css({ lineHeight: 1.55, '& p': { margin: 0 } })}>
                {overview ? (
                  <ExpandableText
                    // Rows stored before the providers stripped jacket copy still
                    // carry it; stripping is idempotent, so doing it again on
                    // cleaned text changes nothing.
                    text={mediaType === 'book' ? stripPublisherPromo(overview) : overview}
                    id={`overview-${item.id}`}
                    markdown
                    fitBeside={`poster-box-${item.id}`}
                  />
                ) : (
                  <p mix={css({ color: 'var(--soft)' })}>No description available.</p>
                )}
              </div>
            </div>
          </div>
          {/* Only offered while nothing is logged, and then it is the question
              the page is for: across the width, ahead of the log. */}
          {tasteVerdict && (
            <TasteVerdictPanel
              {...tasteVerdict}
              action={ui.hrefs.verdict(item.id)}
              returnTo={returnTo}
              mediaType={mediaType}
            />
          )}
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
              ...(interaction ? {} : { [PHONE]: { display: 'contents' } }),
            })}
          >
            <div
              mix={css({ flex: '1 1 240px', minWidth: 0, [PHONE]: interaction ? {} : { display: 'none' } })}
            >
              {interaction ? (
                <>
                  <p
                    mix={css({
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: '8px 12px',
                      margin: 0,
                    })}
                  >
                    <strong>{statusLabelsFor(mediaType)[interaction.status] ?? interaction.status}</strong>
                    {(interaction.rating != null || interaction.disliked) && (
                      <span mix={css({ display: 'flex', alignItems: 'center', gap: '8px' })}>
                        <Rated values={interaction} showValue />
                      </span>
                    )}
                  </p>
                  {/* A one-line preview: the whole note is a tap away in the
                      log it opens, so it doesn't push the page down here. */}
                  {interaction.notes && (
                    <p
                      title={interaction.notes}
                      mix={css({
                        margin: '8px 0 0',
                        fontStyle: 'italic',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      })}
                    >
                      "{interaction.notes}"
                    </p>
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
          {/* Spaced by its own gap, so none of the panels in it carry an outer
              margin: whichever comes first sits flush. */}
          <div mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}>
            {/* Two balanced columns on a wide screen, filled top to bottom in
                this order, so every medium's panels share the width however
                many it has. One panel alone keeps the full width rather than
                leaving half a row empty. Each panel's bottom margin is dropped
                where its column ends, so the gap after the columns is the
                stack's own. */}
            {panelCount > 0 && (
              <div
                mix={css({
                  columns: panelCount > 1 ? 2 : 'auto',
                  columnGap: '16px',
                  '& > *': { breakInside: 'avoid', marginBottom: '16px' },
                  [PHONE]: { columns: 'auto' },
                })}
              >
                <MediaFacts {...factsProps} />
                <CastList cast={cast} />
                {watch && <WhereToWatch {...watch} title={item.title} returnTo={returnTo} />}
              </div>
            )}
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
          {tasteVerdict && (
            <BottomBarItem for={TASTE_VERDICT_MODAL_ID} icon={<SparkleIcon />} label="Would I like it?" />
          )}
          <BottomBarItem for={logModalId} icon={logIcon} label={logLabel} />
        </BottomBar>
      </Page>
    )
  }
}
