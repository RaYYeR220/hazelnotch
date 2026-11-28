import { theme } from './theme'

// Font files for expo-font's useFonts (app/_layout.tsx): Satoshi converted from the web app's woff2,
// JetBrains Mono (OFL) for numbers and addresses.
export const fontFiles = {
  [theme.font.regular]: require('../assets/fonts/Satoshi-Regular.ttf'),
  [theme.font.medium]: require('../assets/fonts/Satoshi-Medium.ttf'),
  [theme.font.bold]: require('../assets/fonts/Satoshi-Bold.ttf'),
  [theme.font.mono]: require('../assets/fonts/JetBrainsMono-Regular.ttf'),
  [theme.font.monoMedium]: require('../assets/fonts/JetBrainsMono-Medium.ttf'),
}
