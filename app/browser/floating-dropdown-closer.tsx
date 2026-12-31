import { clientEntry, ref } from 'remix/component'

// A leaf sentinel, not a wrapper: FloatingDropdown's children are
// server-rendered forms (StatusSelect, StarRatingInput, ...) that a
// client-only bundle can't import or re-render, so this can't take them as
// props the way ProfileMenu takes its menu links. Instead it reaches up to
// the <details> that already exists in the server-rendered HTML.
export const FloatingDropdownCloser = clientEntry(import.meta.url, function FloatingDropdownCloser() {
  return () => (
    <span
      hidden
      mix={ref((node, signal) => {
        const details = node.closest('details')
        if (!details) return

        document.addEventListener(
          'click',
          (event) => {
            if (!details.open) return
            const target = event.target as Element
            // A click inside leaves it open, since it's usually a form being
            // filled in, unless it followed a link: that is the choice made,
            // and a link loaded into a frame leaves the page, and this, in place.
            if (details.contains(target) && !target.closest('a[href]')) return
            details.open = false
          },
          { signal },
        )
      })}
    />
  )
})
