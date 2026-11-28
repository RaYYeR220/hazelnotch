import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { View } from 'react-native'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { fontFiles } from '@/constants/fonts'
import { theme } from '@/constants/theme'

export default function RootLayout() {
  // Fonts ship inside the JS bundle's assets and load at runtime: no native rebuild needed.
  const [loaded, error] = useFonts(fontFiles)
  if (!loaded && !error) return <View style={{ backgroundColor: theme.color.bg, flex: 1 }} />

  return (
    <AppProviders>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.color.bg },
          headerShadowVisible: false,
          headerStyle: { backgroundColor: theme.color.bg },
          headerTintColor: theme.color.ink,
          headerTitleStyle: { color: theme.color.ink, fontFamily: theme.font.medium, fontSize: 17 },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="circle/[id]" options={{ title: 'Circle' }} />
        <Stack.Screen name="notch" options={{ title: 'Notch passport' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan an invite' }} />
        <Stack.Screen name="wallet-lab" options={{ title: 'Wallet lab' }} />
      </Stack>
      <StatusBar style="light" />
    </AppProviders>
  )
}
