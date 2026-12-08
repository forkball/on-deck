// 4px spacing scale — keep every padding/gap value on this grid for a
// consistent rhythm instead of one-off px numbers. card() pads on it too. In
// app/ui/shared because both sides use it: card() renders on the server, and
// client entries import it directly.
export const space = {
  1: '4px',
  2: '8px',
  3: '12px',
  4: '16px',
  5: '20px',
  6: '24px',
  8: '32px',
  10: '40px',
  12: '48px',
} as const
