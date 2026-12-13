import type { Handle } from 'remix/component'
import { css, Fragment } from 'remix/component'

import { StarRatingClearer } from '../../browser/star-rating-clearer.tsx'
import { DISLIKED_INPUT_VALUE } from '../../data/mediaItems.ts'

const STAR_SIZE = 24

export function StarIcon(handle: Handle<{ variant: 'outline' | 'filled'; size?: number }>) {
  return () => {
    const { variant, size = STAR_SIZE } = handle.props
    const d =
      'M12 .587l3.668 7.568 8.332 1.151-6.064 5.828 1.48 8.279L12 19.771l-7.416 3.642 1.48-8.279L.001 9.306l8.332-1.151z'
    return (
      // Colours through CSS, since a var() in a presentation attribute is not
      // read: the fill is the palette's --star, the outline the text colour.
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        mix={css({
          display: 'block',
          // UIkit caps svg at max-width: 100%, which would shrink the star to
          // fit the half-width clip in StarRatingDisplay instead of cropping it.
          maxWidth: 'none',
          color: 'var(--text)',
          fill: variant === 'filled' ? 'var(--star)' : 'none',
        })}
      >
        <path d={d} stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
      </svg>
    )
  }
}

// Half-stars via a clipped overlay: outline underneath, filled on top clipped
// to 0/50/100% width.
export function StarRatingDisplay(handle: Handle<{ value: number }>) {
  return () => {
    const { value } = handle.props

    return (
      <span mix={css({ display: 'inline-flex', gap: '2px', verticalAlign: 'middle' })}>
        {[1, 2, 3, 4, 5].map((i) => {
          const remainder = value - (i - 1)
          const fillWidth = remainder >= 1 ? '100%' : remainder >= 0.5 ? '50%' : '0%'

          return (
            <span
              key={i}
              mix={css({
                position: 'relative',
                display: 'inline-block',
                width: `${STAR_SIZE}px`,
                height: `${STAR_SIZE}px`,
              })}
            >
              <span mix={css({ position: 'absolute', inset: 0 })}>
                <StarIcon variant="outline" />
              </span>
              <span mix={css({ position: 'absolute', inset: 0, overflow: 'hidden', width: fillWidth })}>
                <StarIcon variant="filled" />
              </span>
            </span>
          )
        })}
      </span>
    )
  }
}

// Words rather than an empty star row: a dislike is the absence of a score, and
// five empty stars would read as "rated it zero".
export function DislikedDisplay() {
  return () => (
    <span mix={css({ display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle' })}>
      Not for me
    </span>
  )
}

// The rating as it reads in a log line: a score, an explicit dislike, or
// nothing at all — three different things, and "unrated" is not zero stars.
// The schema keeps a score and a dislike apart, so at most one is set.
// `showValue` puts the number after the stars: "★★★½☆ (3.5)".
export function Rated(
  handle: Handle<{ values: { rating: number | null; disliked: boolean | null }; showValue?: boolean }>,
) {
  return () => {
    const { values, showValue } = handle.props
    const { rating, disliked } = values

    if (disliked) return <DislikedDisplay />
    if (rating == null) return <span mix={css({ color: 'var(--muted)' })}>unrated</span>
    return (
      <>
        <StarRatingDisplay value={rating} />
        {showValue && ` (${rating})`}
      </>
    )
  }
}

const STEPS = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5]

// The opt-out, styled as a chip. Its radio is hidden outright, so the label
// carries the state rather than an invisible control beside it.
const CHOICE_GROUP = {
  display: 'inline-flex',
  alignItems: 'center',
  fontSize: '13px',
  '& input': {
    position: 'absolute',
    width: 0,
    height: 0,
    opacity: 0,
    pointerEvents: 'none',
  },
  // Generous at the ends because the 999px radius curves back over them: the
  // text otherwise begins while the border is still closing.
  '& label': {
    padding: '0 26px',
    display: 'inline-block',
    borderRadius: '999px',
    border: '1px solid var(--rule)',
    color: 'var(--soft)',
    cursor: 'pointer',
    // Off the same constant as the stars it sits beside, so the two can't drift.
    // `box-sizing: border-box` makes this the outer height, and line-height less
    // the 1px borders centres the text, so the padding above is inline only.
    height: `${STAR_SIZE}px`,
    lineHeight: `${STAR_SIZE - 2}px`,
    whiteSpace: 'nowrap',
  },
  '& label:hover': {
    borderColor: 'var(--muted)',
    color: 'var(--text)',
  },
  '& input:checked + label': {
    borderColor: 'var(--text)',
    backgroundColor: 'var(--text)',
    color: 'var(--paper)',
  },
} as const

// One question with three kinds of answer in a single radio group: a score, no
// score, or a dislike. parseRatingSubmission unpacks the one submitted value
// into the two columns that store it.
//
// 10 radios in descending DOM order, displayed row-reverse so `:checked ~ label`
// fills the current star plus every lower one. No JS.
//
// The opt-out sits outside the star strip: it is a refusal to score, not the
// bottom of the scale, and in line with the stars it would read as the low number
// it isn't. Unrated has no control at all — it is simply no star selected, which
// is where clicking the current selection lands you (StarRatingClearer).
//
// The label carries the styling; the radios themselves are hidden (`& input`).
export function StarRatingInput(
  handle: Handle<{ name: string; defaultValue: number | null; idPrefix?: string; disliked?: boolean | null }>,
) {
  return () => {
    const { name, defaultValue, idPrefix = name, disliked = null } = handle.props
    const half = STAR_SIZE / 2
    const dislikedId = `${idPrefix}-disliked`

    // A dislike and a score are mutually exclusive, so a disliked row has no
    // star selected.
    const isDisliked = disliked === true

    return (
      <span
        class="rating-group"
        mix={css({
          display: 'inline-flex',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
        })}
      >
        <span
          mix={css({
            display: 'inline-flex',
            flexDirection: 'row-reverse',
            verticalAlign: 'middle',
            '& input': {
              position: 'absolute',
              width: 0,
              height: 0,
              opacity: 0,
              pointerEvents: 'none',
            },
            '& label': {
              display: 'inline-block',
              width: `${half}px`,
              height: `${STAR_SIZE}px`,
              overflow: 'hidden',
              cursor: 'pointer',
              backgroundImage: 'url(/vendor/stars/star-outline.svg)',
              backgroundSize: `${STAR_SIZE}px ${STAR_SIZE}px`,
              backgroundRepeat: 'no-repeat',
            },
            '& input:checked ~ label, & input:checked + label': {
              backgroundImage: 'url(/vendor/stars/star-filled.svg)',
            },
          })}
        >
          {STEPS.map((step) => {
            const isRightHalf = Number.isInteger(step)
            const id = `${idPrefix}-${String(step).replace('.', '_')}`
            return (
              <Fragment key={step}>
                <input type="radio" id={id} name={name} value={step} defaultChecked={defaultValue === step} />
                <label
                  for={id}
                  title={String(step)}
                  mix={css({ backgroundPosition: isRightHalf ? `-${half}px 0` : '0 0' })}
                />
              </Fragment>
            )
          })}
        </span>

        <span mix={css({ fontSize: '13px', color: 'var(--muted)' })}>or</span>

        {/* Same radio group as the stars, so picking this deselects them. It
            sits outside the strip above, whose `input:checked ~ label` fill
            rules would otherwise treat it as a step. */}
        <span mix={css({ ...CHOICE_GROUP })}>
          <input
            type="radio"
            id={dislikedId}
            name={name}
            value={DISLIKED_INPUT_VALUE}
            defaultChecked={isDisliked}
          />
          <label for={dislikedId} class="rating-choice">
            Not for me
          </label>
        </span>

        {/* Nothing selected submits no `rating` field at all, which the log
            actions default to '' and read as unrated — so clearing needs no
            control of its own, only this. */}
        <StarRatingClearer />
      </span>
    )
  }
}
