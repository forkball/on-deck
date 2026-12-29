import type { Handle, Props } from 'remix/component'
import { css } from 'remix/component'

import { Link } from './form-controls.tsx'

// A catalog entry's poster or cover, or a frame of the same size when the
// catalog has none, so whatever sits beside it lines up either way. Every page
// that shows one draws it through here, at one of the sizes below, rather than
// writing out its own width and corner.
//
// In app/ui/shared because client entries show posters too (the import
// picker, the search suggestions).

// Width and corner per size. `crop`: drawn at 2:3 whatever the image's own
// shape, for a small thumbnail in a dense list; the larger sizes keep the
// cover's own proportions, since a book or game cover is rarely 2:3.
const SIZES = {
  // A search suggestion beside its label.
  tiny: { width: '28px', radius: '3px', crop: true },
  // A line in the import review.
  thumb: { width: '32px', radius: '3px', crop: true },
  // A log entry.
  row: { width: '48px', radius: '4px', crop: false },
  // A search result or a recommendation.
  card: { width: '60px', radius: '4px', crop: false },
  // The day's lucky pick.
  feature: { width: '72px', radius: '4px', crop: false },
  // The head of a detail page.
  detail: { width: '180px', radius: '8px', crop: false },
  // As wide as its column: a tile in the import picker's grid.
  fill: { width: '100%', radius: '3px', crop: true },
} as const

export type PosterSize = keyof typeof SIZES

// What stands in for a missing poster: an outlined frame, a sunk tile, or
// nothing at all (a suggestion's label reads fine without one).
type Placeholder = 'frame' | 'sunk' | 'none'

export function Poster(
  handle: Handle<{
    src: string | null | undefined
    size: PosterSize
    alt?: string
    placeholder?: Placeholder
    // Said inside the placeholder, for one large enough to hold a line.
    emptyText?: string
    // A link around the poster, to the page it stands for. The placeholder is
    // never a link: there is nothing in it to click.
    href?: string
    lazy?: boolean
    // Layout only, on the outermost element: alignment, order.
    mix?: Props<'span'>['mix']
  }>,
) {
  return () => {
    const { src, size, alt = '', placeholder = 'frame', emptyText, href, lazy, mix } = handle.props
    const { width, radius, crop } = SIZES[size]
    const box = { width, flex: '0 0 auto', borderRadius: radius }

    if (!src) {
      if (placeholder === 'none') return null
      return (
        <span
          mix={[
            css({
              ...box,
              aspectRatio: '2 / 3',
              ...(placeholder === 'sunk'
                ? { display: 'block', background: 'var(--paper-sunk)' }
                : { display: 'block', border: '1px solid var(--rule)' }),
              ...(emptyText
                ? {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '16px',
                    color: 'var(--muted)',
                    textAlign: 'center',
                  }
                : {}),
            }),
            ...(mix ? [mix] : []),
          ]}
        >
          {emptyText}
        </span>
      )
    }

    const elevated = size !== 'tiny' && size !== 'thumb'
    const img = (
      <img
        src={src}
        alt={alt}
        loading={lazy ? 'lazy' : undefined}
        mix={[
          css({
            ...box,
            display: 'block',
            ...(elevated ? { boxShadow: 'var(--shadow-poster)' } : {}),
            ...(crop ? { aspectRatio: '2 / 3', objectFit: 'cover' } : {}),
          }),
          ...(href || !mix ? [] : [mix]),
        ]}
      />
    )
    return href ? (
      <Link variant="wrap" href={href} mix={[css({ flex: '0 0 auto' }), ...(mix ? [mix] : [])]}>
        {img}
      </Link>
    ) : (
      img
    )
  }
}
