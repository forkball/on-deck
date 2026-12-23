import type { Handle } from 'remix/component'
import { css } from 'remix/component'

const trackStyle = css({
  height: '14px',
  border: '1px solid var(--rule)',
  borderRadius: '999px',
  background: 'var(--paper-sunk)',
  overflow: 'hidden',
})

const fillStyle = css({
  position: 'relative',
  overflow: 'hidden',
  height: '100%',
  background: 'var(--success-fill)',
  borderRight: '1px solid var(--success-rule)',
  transition: 'width 0.6s ease-out',
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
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

// How far along something is. Decorative: the text beside it says the same.
// `fillId` is for a page that moves the bar itself. `moving` goes off once
// nothing is being worked on.
export function ProgressBar(handle: Handle<{ percent: number; fillId?: string; moving?: boolean }>) {
  return () => {
    const { percent, fillId, moving = true } = handle.props
    return (
      <div aria-hidden="true" mix={trackStyle}>
        <div id={fillId} mix={[fillStyle, moving ? sheenStyle : undefined]} style={`width: ${percent}%`} />
      </div>
    )
  }
}
