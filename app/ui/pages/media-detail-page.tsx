import type { Handle } from 'remix/component'
import { css, Frame } from 'remix/component'

import type { Consumption, ConsumptionKey } from '../../data/consumptions.ts'
import type { MediaItem, UserMediaInteraction } from '../../data/schema.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { statusLabelsFor } from '../../interactionStatus.ts'
import { routes } from '../../routes.ts'
import { Page } from '../components/page.tsx'
import { PencilIcon, PlusIcon, SparkleIcon } from '../components/trigger-icons.tsx'
import { ExpandableText } from '../components/expandable-text.tsx'
import { ImageCarousel } from '../components/image-carousel.tsx'
import { Modal } from '../components/modal.tsx'
import { ConsumptionTimes, LOG_TIME_FRAME } from '../components/consumption-times.tsx'
import { logFormId, timeHref } from '../components/log-time-panel.tsx'
import { MediaLogForm } from '../components/media-log-form.tsx'
import { PosterLightbox } from '../components/poster-lightbox.tsx'
import { hasMediaFacts, MediaFacts, releaseYears } from '../components/media-facts.tsx'
import { CastList } from '../components/cast-list.tsx'
import { WhereToWatch, type WhereToWatchProps } from '../components/where-to-watch.tsx'
import {
  TASTE_VERDICT_MODAL_ID,
  TasteVerdictPanel,
  type TasteVerdictProps,
} from '../components/taste-verdict.tsx'
import { FloatingAction, FloatingActions } from '../components/floating-actions.tsx'
import { Collapsible } from '../shared/collapsible.tsx'
import { Field } from '../shared/field.tsx'
import { parseMediaMetadata } from '../../data/mediaMetadata.ts'
import { stripPublisherPromo } from '../../data/catalog/blurb.ts'
import { catalogPageFor } from '../../data/catalog/links.ts'
import { Rated } from '../components/star-rating.tsx'
import { backLinkFrom, withReturnTo } from '../back-link.ts'
import { Button, Link, TextInput } from '../shared/form-controls.tsx'
import { MediaTypeTag } from '../components/media-type-tag.tsx'
import { card, CARD_HEADING } from '../shared/card.ts'
import { PHONE } from '../shared/breakpoints.ts'
import { space } from '../shared/spacing.ts'

export interface MediaDetailPageProps {
  mediaType: ActiveMediaType
  item: MediaItem
  interaction: UserMediaInteraction | null
  // Every time through the title, newest first — see data/consumptions.ts.
  times: Consumption[]
  // The time the log's edit modal shows, from `?time=`; the latest when unset.
  openTime?: ConsumptionKey | null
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
  tasteVerdict?: Pick<TasteVerdictProps, 'verdict' | 'order' | 'error' | 'justAsked'> | null
}

// Shared by every media type's detail route. Everything type-specific comes
// from MEDIA_TYPE_UI.
export function MediaDetailPage(handle: Handle<MediaDetailPageProps>) {
  return () => {
    const {
      mediaType,
      item,
      interaction,
      times,
      openTime,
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
    const hasPanels = hasMediaFacts(factsProps) || cast.length > 0 || watch != null
    const logLabel = interaction ? 'Edit log' : 'Log'
    const logIcon = interaction ? <PencilIcon /> : <PlusIcon />

    return (
      // No heading: the title sits beside the poster, in the layout below.
      <Page title={item.title} back={backLink} displayName={displayName}>
        {rematched && (
          <p mix={css({ color: 'var(--success)' })}>
            {merged
              ? `Merged into the existing correct entry for this ${ui.itemNoun} — logs from everyone who had it under the wrong entry now live here too.`
              : `Updated to match the correct ${ui.itemNoun} on ${ui.catalogName}.`}
          </p>
        )}
        {/* The same shape for every medium, in one DOM order that is also the
            phone's: the title, credit and year, the poster beside the
            overview, the taste verdict while nothing is logged, your log,
            the work's details in one card, and the screenshots. */}
        <div mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}>
          <div mix={css({ display: 'flex', flexDirection: 'column', gap: '8px' })}>
            {/* What kind of thing it is, as a small label over the heading;
                then title, creator, year and the description: the order a
                work is asked about. Above the poster, so the heading has the
                whole width and the description starts level with the poster. */}
            <MediaTypeTag type={mediaType} />
            <h1 mix={css({ margin: 0 })}>{item.title}</h1>
            {/* Unlabelled: the type above says whether the name directed,
                wrote or developed it. */}
            {(creator || years) && (
              <p
                mix={css({
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0 10px',
                  margin: 0,
                  fontSize: '18px',
                  color: 'var(--soft)',
                })}
              >
                {creator && (
                  // Every name when there are several: a film's `creator`
                  // already joins them, a book's is only the first.
                  <strong mix={css({ color: 'var(--text)' })}>
                    {creators.length > 1 ? creators.join(', ') : creator}
                  </strong>
                )}
                {creator && years && <span aria-hidden="true">·</span>}
                {years && <span>{years}</span>}
              </p>
            )}
          </div>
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
            {/* Beside the poster: what the title is about is read first,
                ahead of every panel. Cut level with the poster, so the cards
                start under it. */}
            <div mix={css({ lineHeight: 1.55, minWidth: 0, '& p': { margin: 0 } })}>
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
              // With nothing logged a phone has only the floating Log button to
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
                  {/* A preview that opens in place, so a long note doesn't push
                      the page down until it is asked for. */}
                  {interaction.notes && (
                    <div mix={css({ margin: '8px 0 0', fontStyle: 'italic', lineHeight: 1.5 })}>
                      <ExpandableText
                        text={`"${interaction.notes}"`}
                        id={`log-note-${item.id}`}
                        maxLines={2}
                        measured
                      />
                    </div>
                  )}
                  <ConsumptionTimes
                    interactionId={interaction.id}
                    times={times}
                    mediaType={mediaType}
                    title={item.title}
                    returnTo={returnTo}
                  />
                </>
              ) : (
                <p mix={css({ margin: 0, color: 'var(--soft)' })}>You haven't logged this one yet.</p>
              )}
            </div>

            {/* Named in words rather than by an icon alone, beside the log
                it acts on; a phone opens it from its floating action instead. */}
            <Modal phone="bar" id={logModalId} triggerLabel={logLabel} title={item.title}>
              {/* With several times through, one at a time: the frame
                  holds the one picked, which the page's own request for it
                  renders (LogTimePanel). */}
              {interaction && times.length > 1 ? (
                <Frame name={LOG_TIME_FRAME} src={timeHref(item, from, openTime ?? 'latest')} />
              ) : (
                <MediaLogForm
                  mediaType={mediaType}
                  interaction={interaction}
                  action={
                    interaction
                      ? routes.interactions.update.href({ interactionId: String(interaction.id) })
                      : ui.hrefs.log(item.id)
                  }
                  formId={logFormId(mediaType, item)}
                  returnTo={returnTo}
                />
              )}
            </Modal>
          </div>
          {/* Spaced by its own gap, so none of the panels in it carry an outer
              margin: whichever comes first sits flush. */}
          <div mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}>
            {/* Everything about the work itself in one card, a section each,
                ruled apart, rather than a card each: cards of unequal height
                leave gaps however they are arranged. */}
            {hasPanels && (
              <div
                mix={css({
                  ...card(),
                  '& > * + *': {
                    borderTop: '1px solid var(--rule)',
                    marginTop: space[4],
                    paddingTop: space[4],
                  },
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
        <FloatingActions>
          {tasteVerdict && (
            <FloatingAction for={TASTE_VERDICT_MODAL_ID} icon={<SparkleIcon />} label="Would I like it?" />
          )}
          <FloatingAction for={logModalId} icon={logIcon} label={logLabel} emphasis="primary" />
        </FloatingActions>
      </Page>
    )
  }
}
