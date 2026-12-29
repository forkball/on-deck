import type { Handle } from 'remix/component'
import { css } from 'remix/component'

const trackStyle = css({
  height: '12px',
  border: '1px solid var(--rule)',
  borderRadius: 'var(--radius-pill)',
  background: 'var(--paper-sunk)',
  overflow: 'hidden',
})

const compactTrackStyle = css({
  display: 'block',
  height: '4px',
  borderRadius: 'var(--radius-pill)',
  background: 'var(--rule)',
  overflow: 'hidden',
})

const fillStyle = css({
  position: 'relative',
  overflow: 'hidden',
  height: '100%',
  background: 'var(--accent-fill)',
  borderRight: '1px solid var(--accent-rule)',
  transition: 'width 0.6s ease-out',
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
})

const compactFillStyle = css({
  display: 'block',
  height: '100%',
  background: 'var(--accent)',
})

// The light that crosses the filled part, so a bar waiting on one long step
// still reads as working.
const sheenStyle = css({
  '@keyframes progress-sheen': {
    from: { transform: 'translateX(-100%)' },
    to: { transform: 'translateX(100%)' },
  },
  '&::after': {
    content: '""',
    position: 'absolute',
    inset: 0,
    background: 'linear-gradient(90deg, transparent, var(--paper), transparent)',
    opacity: 0.7,
    animation: 'progress-sheen 1.8s ease-in-out infinite',
  },
  '@media (prefers-reduced-motion: reduce)': { '&::after': { display: 'none' } },
})

// For a wait with no steps to count: a stretch of fill crossing the track,
// rather than a width that would claim to know how far along it is.
const unmeasuredStyle = css({
  '@keyframes progress-cross': {
    from: { transform: 'translateX(-100%)' },
    to: { transform: 'translateX(250%)' },
  },
  '@keyframes progress-pulse': { from: { opacity: 0.4 }, to: { opacity: 1 } },
  width: '40%',
  height: '100%',
  borderRadius: 'var(--radius-pill)',
  background: 'linear-gradient(90deg, transparent, var(--accent-fill) 40%, var(--accent-rule))',
  animation: 'progress-cross 1.8s ease-in-out infinite',
  '@media (prefers-reduced-motion: reduce)': {
    width: '100%',
    background: 'var(--accent-fill)',
    animation: 'progress-pulse 2s ease-in-out infinite alternate',
  },
})

// How far along something is. Decorative: the text beside it says the same.
// Without a `percent` it only says that something is being worked on.
// `fillId` is for a page that moves the bar itself. `moving` goes off once
// nothing is being worked on. `size="sm"` draws the thin static bar used on
// credit tiles.
export function ProgressBar(
  handle: Handle<{ percent?: number; fillId?: string; moving?: boolean; size?: 'md' | 'sm' }>,
) {
  return () => {
    const { percent, fillId, moving = true, size = 'md' } = handle.props
    if (size === 'sm') {
      return (
        <span aria-hidden="true" mix={compactTrackStyle}>
          <span mix={compactFillStyle} style={`width: ${percent ?? 0}%`} />
        </span>
      )
    }
    return (
      <div aria-hidden="true" mix={trackStyle}>
        {percent == null ? (
          <div mix={unmeasuredStyle} />
        ) : (
          <div id={fillId} mix={[fillStyle, moving ? sheenStyle : undefined]} style={`width: ${percent}%`} />
        )}
      </div>
    )
  }
}
