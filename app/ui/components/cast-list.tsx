import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { CastMember } from '../../data/mediaMetadata.ts'
import { CARD_HEADING } from '../shared/card.ts'
import { PHONE } from '../shared/breakpoints.ts'

export function CastList(handle: Handle<{ cast: CastMember[] }>) {
  return () => {
    const { cast } = handle.props
    if (cast.length === 0) return <></>

    return (
      <section>
        <h2 mix={css(CARD_HEADING)}>Cast</h2>
        {/* Two aligned columns rather than "Name as Character" run together: a
            bold name and its part at the same size read as one long line. The
            part is the lesser half, so it is smaller and lighter. Two pairs
            to a row across a wide card, so a long cast isn't a tall strip. */}
        <dl
          mix={css({
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, max-content) 1fr)',
            gap: '4px 16px',
            [PHONE]: { gridTemplateColumns: 'minmax(0, max-content) 1fr' },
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
