import { clientEntry, ref } from 'remix/component'

interface TextFitterProps {
  // The element the text should stop level with: a detail page's poster.
  // Without one, the text stops at `fallbackLines`.
  besideId?: string
  // How many lines to allow when that element isn't beside the text — on a
  // phone the poster is above it, so there is no edge to stop at.
  fallbackLines: number
}

// Decides where ExpandableText's measured text is cut, and whether it needs a
// toggle at all, which only layout can say: the room down to the poster's
// bottom edge depends on how the title wrapped, and how many lines a note
// takes depends on the width it gets; a character count can't know either. A
// leaf sentinel like StarRatingClearer, reaching up to the server-rendered
// wrapper.
//
// It only measures and marks: `--fit-max` is the height to stop at and
// `data-overflowing` says the text runs past it. The cut, the fade and the
// "Read more" / "Read less" swap are the wrapper's own CSS, so with JS off
// nothing is marked and the full text shows. Measured again whenever the
// wrapper or the poster changes size: a resize, or the poster image loading.
export const TextFitter = clientEntry<TextFitterProps>(import.meta.url, function TextFitter(handle) {
  return () => {
    const { besideId, fallbackLines } = handle.props

    return (
      <span
        hidden
        mix={ref((node, signal) => {
          const box = node.parentElement
          const body = box?.querySelector<HTMLElement>('.clamped')
          if (!box || !body) return
          const beside = besideId ? document.getElementById(besideId) : null

          const fit = () => {
            const lineHeight = Number.parseFloat(getComputedStyle(body).lineHeight) || 24
            const bodyTop = body.getBoundingClientRect().top
            const edge = beside?.getBoundingClientRect()
            // Beside means level with the text, not above it.
            const isBeside = edge && edge.bottom > bodyTop && edge.right <= body.getBoundingClientRect().left
            // Less a line, for the toggle under the text.
            const lines = isBeside
              ? Math.max(3, Math.floor((edge.bottom - bodyTop - lineHeight) / lineHeight))
              : fallbackLines
            const max = lines * lineHeight

            if (body.scrollHeight > max + 1) {
              box.style.setProperty('--fit-max', `${max}px`)
              box.dataset.overflowing = ''
            } else {
              box.style.removeProperty('--fit-max')
              delete box.dataset.overflowing
            }
          }

          fit()
          const observer = new ResizeObserver(fit)
          observer.observe(box.parentElement ?? box)
          if (beside) observer.observe(beside)
          signal.addEventListener('abort', () => observer.disconnect())
        })}
      />
    )
  }
})
