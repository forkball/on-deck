import type { Handle, Props, RemixNode } from 'remix/component'
import { css } from 'remix/component'

export type BadgeTone = 'neutral' | 'accent'

const TONE_STYLE: Record<BadgeTone, Record<string, string>> = {
  neutral: {
    background: 'var(--paper-tint)',
    borderColor: 'var(--rule)',
    color: 'var(--soft)',
  },
  accent: {
    background: 'var(--accent-tint)',
    borderColor: 'var(--accent-rule)',
    color: 'var(--accent)',
  },
}

// A compact pill label shared across cards, counts and form hints. Lives in
// app/ui/shared so both server pages and client entries render one pill style.
export function Badge(
  handle: Handle<{
    tone?: BadgeTone
    // Overrides border and text colour for a status badge (statusBadgeColor).
    color?: string
    role?: Props<'span'>['role']
    'aria-label'?: string
    class?: string
    mix?: Props<'span'>['mix']
    children?: RemixNode
  }>,
) {
  return () => {
    const {
      tone = 'neutral',
      color,
      role,
      'aria-label': ariaLabel,
      class: className,
      mix,
      children,
    } = handle.props
    return (
      <span
        role={role}
        aria-label={ariaLabel}
        class={className}
        mix={[
          css({
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '12px',
            fontWeight: 500,
            lineHeight: 1.3,
            padding: '2px 9px',
            borderRadius: 'var(--radius-pill)',
            border: '1px solid var(--rule)',
            whiteSpace: 'nowrap',
            ...TONE_STYLE[tone],
            ...(color ? { background: 'var(--paper)', borderColor: color, color } : {}),
          }),
          ...(mix ? [mix] : []),
        ]}
      >
        {children}
      </span>
    )
  }
}
