import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { largePosterUrl } from '../../data/catalog/posterUrls.ts'
import { ToggleLabel } from '../shared/form-controls.tsx'
import { Poster } from '../shared/poster.tsx'
import { Modal } from './modal.tsx'

// A detail page's poster, which opens a larger copy of itself when tapped. No
// poster, nothing to open: the placeholder is drawn as it is.
export function PosterLightbox(handle: Handle<{ id: string; src: string | null; title: string }>) {
  return () => {
    const { id, src, title } = handle.props
    const alt = `${title} poster`
    if (!src) return <Poster src={null} size="detail" alt={alt} emptyText="No poster available" />

    return (
      <div>
        <ToggleLabel for={id} title="View larger" mix={css({ display: 'block', cursor: 'zoom-in' })}>
          <Poster src={src} size="detail" alt={alt} />
        </ToggleLabel>
        <Modal id={id} title={title} closeOnOutsideTap>
          {/* Loaded only once opened: the browser skips a lazy image while its
              overlay is display: none. */}
          <img
            src={largePosterUrl(src)}
            alt={alt}
            loading="lazy"
            mix={css({
              display: 'block',
              maxWidth: '100%',
              maxHeight: 'calc(90vh - 120px)',
              margin: '0 auto',
              borderRadius: '8px',
            })}
          />
        </Modal>
      </div>
    )
  }
}
