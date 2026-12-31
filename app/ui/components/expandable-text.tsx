import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { TextFitter } from '../../browser/text-fitter.tsx'
import { Markdown, markdownToPlainText } from './markdown.tsx'

// Roughly one clamped line at the detail page's width. Only decides whether a
// toggle is worth rendering — CSS does the clamping. Erring low costs a
// redundant toggle; erring high clips text with no way to expand it.
const CHARS_PER_LINE = 80

// Computed selector keys infer a string index signature CSSProps rejects —
// same as tabsStyle in media-tabs.tsx.
type CSSStyle = Parameters<typeof css>[0]

// Descriptions arrive with their paragraph breaks as newlines; without this
// they collapse and a multi-paragraph synopsis renders as one block.
const paragraphStyle = { whiteSpace: 'pre-line' } as const

const HIDDEN_CHECKBOX = { position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }

// Opened: the text whole, and "Read less" in place of "Read more".
function openRules(style: Record<string, unknown>, id: string, open: Record<string, string>) {
  style[`&:has(#${id}:checked) .clamped`] = open
  style[`&:has(#${id}:checked) .more`] = { display: 'none' }
  style[`&:has(#${id}:checked) .less`] = { display: 'block' }
}

function clampStyle(id: string, maxLines: number): CSSStyle {
  const style: Record<string, unknown> = {
    '& input[type="checkbox"]': HIDDEN_CHECKBOX,
    '& .clamped': {
      ...paragraphStyle,
      display: '-webkit-box',
      WebkitLineClamp: String(maxLines),
      WebkitBoxOrient: 'vertical',
      overflow: 'hidden',
      margin: 0,
    },
    '& .toggle': { display: 'block', marginTop: '6px' },
    '& .less': { display: 'none' },
  }
  openRules(style, id, { display: 'block', overflow: 'visible' })
  return style as CSSStyle
}

// Cut at a height TextFitter measures rather than at a line count, and only
// once it has said the text runs past it: unmarked, the text shows whole. Faded
// at the cut rather than ending on a clipped line.
function fitStyle(id: string): CSSStyle {
  const style: Record<string, unknown> = {
    '& input[type="checkbox"]': HIDDEN_CHECKBOX,
    '& .clamped': { ...paragraphStyle, margin: 0 },
    '& .toggle': { display: 'none', marginTop: '6px' },
    '&[data-overflowing] .clamped': {
      maxHeight: 'var(--fit-max)',
      overflow: 'hidden',
      maskImage: 'linear-gradient(to bottom, #000 calc(100% - 1.5em), transparent)',
    },
    '&[data-overflowing] .more': { display: 'block' },
  }
  openRules(style, id, { maxHeight: 'none', maskImage: 'none' })
  return style as CSSStyle
}

export interface ExpandableTextProps {
  text: string
  // Must be unique on the page — drives the checkbox id the CSS keys off.
  id: string
  maxLines?: number
  // Render the text as Markdown — catalogue descriptions, which Open Library
  // writes in it. Off for text the app composed itself.
  markdown?: boolean
  // Cut level with the bottom of the element with this id (a detail page's
  // poster) instead of at `maxLines`, which is then the cut only when that
  // element isn't beside the text. See TextFitter.
  fitBeside?: string
  // Cut at `maxLines` as measured in the browser rather than guessed from the
  // length, for text in a column narrow enough that the guess would clip it
  // with no toggle. Implied by `fitBeside`.
  measured?: boolean
}

// CSS-only, like the rest of the app: a hidden checkbox holds the state and two
// toggles swap places, so no hydration. `-webkit-line-clamp` does the clamping
// and, despite the prefix, is supported everywhere current.
export function ExpandableText(handle: Handle<ExpandableTextProps>) {
  return () => {
    const { text, id, maxLines = 5, markdown = false, fitBeside } = handle.props
    const measured = handle.props.measured || fitBeside != null
    // Measured without the markup, which takes no room once rendered.
    const length = markdown ? markdownToPlainText(text).length : text.length

    // Short enough that a toggle would be noise — render it plainly. Not
    // decided here when fitting: only layout knows whether it runs past.
    if (!measured && length <= CHARS_PER_LINE * maxLines) {
      return markdown ? <Markdown text={text} /> : <p mix={css(paragraphStyle)}>{text}</p>
    }

    const toggle = css({
      cursor: 'pointer',
      fontSize: '13px',
      color: 'var(--soft)',
      textDecoration: 'underline',
    })

    return (
      <div mix={css(measured ? fitStyle(id) : clampStyle(id, maxLines))}>
        <input type="checkbox" id={id} />
        {markdown ? <Markdown text={text} class="clamped" /> : <p class="clamped">{text}</p>}
        <span class="toggle more">
          <label for={id} mix={toggle}>
            Read more
          </label>
        </span>
        <span class="toggle less">
          <label for={id} mix={toggle}>
            Read less
          </label>
        </span>
        {measured && <TextFitter besideId={fitBeside} fallbackLines={maxLines} />}
      </div>
    )
  }
}
