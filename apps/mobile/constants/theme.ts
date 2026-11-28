// Design tokens: variant V03 ("graphite + jade"), the same look as the web app. Hairlines instead of
// shadows; jade marks the one thing to do; notches are thin vertical ticks.
export const theme = {
  color: {
    bg: '#121211',
    card: '#1b1b19',
    cell: '#222220',
    line: 'rgba(242,241,236,0.08)',
    line2: 'rgba(242,241,236,0.14)',
    ink: '#f2f1ec',
    ink2: '#a3a29c',
    ink3: '#6b6a65',
    jade: '#3ccb8f',
    jadeHi: '#8be3bd',
    jadeDeep: '#1f8a5f',
    jadeWash: 'rgba(60,203,143,0.08)',
    jadeLine: 'rgba(60,203,143,0.45)',
    onJade: '#08130e',
    red: '#ff6359',
    redWash: 'rgba(255,99,89,0.10)',
    amber: '#f0b04a',
  },
  radius: { card: 28, cardSm: 22, cell: 18, btn: 14, chip: 999 },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 22, xxl: 32 },
  // Loaded at runtime with expo-font (app/_layout.tsx). Android does not synthesize weights for custom
  // fonts, so each weight is its own family; never combine these with fontWeight.
  font: {
    regular: 'Satoshi',
    medium: 'Satoshi-Medium',
    bold: 'Satoshi-Bold',
    mono: 'JetBrainsMono',
    monoMedium: 'JetBrainsMono-Medium',
  },
  size: { display: 52, title: 34, heading: 17, body: 15, small: 13, tiny: 12 },
} as const
