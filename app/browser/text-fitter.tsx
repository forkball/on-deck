import { clientEntry, ref } from 'remix/component'

interface TextFitterProps {
  // The element the text should stop level with: a detail page's poster.
  besideId: string
  // How many lines to allow when that element isn't beside the text — on a
  // phone the poster is above it, so there is no edge to stop at.
  fallbackLines: number
}

// Decides where ExpandableText's `fitBeside` text is cut, which only layout can
// say: the room down to the poster's bottom edge depends on how the title
// wrapped, and a character count can't know that. A leaf sentinel like
// StarRatingClearer, reaching up to the server-rendered wrapper.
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
          const beside = document.getElementById(besideId)

          const fit = () => {
            const lineHeight = Number.parseFloat(getComputedStyle(body).lineHeight) || 24
            const bodyTop = body.getBoundingClientRect().top
            const edge = beside?.getBoundingClientRect()
            // Beside means level with the text, not above it.
            const room =
              edge && edge.bottom > bodyTop && edge.right <= body.getBoundingClientRect().left
                ? // Less a line, for the toggle under the text.
                  edge.bottom - bodyTop - lineHeight
                : fallbackLines * lineHeight
            const lines = Math.max(3, Math.floor(room / lineHeight))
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
