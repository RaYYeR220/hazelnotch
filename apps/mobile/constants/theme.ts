// Placeholder dark-neutral tokens. The real design system replaces these; screens should read
// colours and spacing from here rather than hard-coding them so the swap is one file.
export const theme = {
  color: {
    bg: '#0E0F11',
    surface: '#16181B',
    surfaceRaised: '#1D2024',
    border: '#272A2F',
    text: '#ECEDEE',
    textMuted: '#8B9099',
    accent: '#C9A26B',
    accentText: '#0E0F11',
    danger: '#E5484D',
    success: '#46A758',
  },
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 8, md: 12, lg: 16 },
  font: { title: 26, heading: 18, body: 15, small: 13 },
} as const
