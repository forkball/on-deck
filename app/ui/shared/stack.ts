import { space } from './spacing.ts'

export type SpaceStep = keyof typeof space

// Unstyled vertical list stack on the 4px spacing grid. Spread into css() when
// a list also carries borders or padding of its own.
export function stackList(gap: SpaceStep = 3) {
  return {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column' as const,
    gap: space[gap],
  }
}
