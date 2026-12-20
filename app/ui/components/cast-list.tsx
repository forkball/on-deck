import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { CastMember } from '../../data/mediaMetadata.ts'
import { card, CARD_HEADING } from '../shared/card.ts'

export function CastList(handle: Handle<{ cast: CastMember[] }>) {
  return () => {
    const { cast } = handle.props
    if (cast.length === 0) return <></>

    return (
      <section mix={css(card())}>
        <h2 mix={css(CARD_HEADING)}>Cast</h2>
        {/* Two aligned columns rather than "Name as Character" run together: a
            bold name and its part at the same size read as one long line. The
            part is the lesser half, so it is smaller and lighter. */}
        <dl
          mix={css({
            display: 'grid',
            gridTemplateColumns: 'minmax(0, max-content) 1fr',
            gap: '4px 16px',
            alignItems: 'baseline',
            margin: 0,
          })}
        >
          {cast.map((member) => (
            <>
              <dt mix={css({ margin: 0, color: 'var(--text)' })}>{member.name}</dt>
              <dd mix={css({ margin: 0, color: 'var(--muted)', fontSize: '14px' })}>
                {member.character ?? ''}
              </dd>
            </>
          ))}
        </dl>
      </section>
    )
  }
}
