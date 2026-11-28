import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { theme } from '@/constants/theme'

export default function RootLayout() {
  return (
    <AppProviders>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.color.bg },
          headerShadowVisible: false,
          headerStyle: { backgroundColor: theme.color.bg },
          headerTintColor: theme.color.text,
          headerTitleStyle: { color: theme.color.text },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="circle/[id]" options={{ title: 'Circle' }} />
        <Stack.Screen name="notch" options={{ title: 'Notch passport' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan invite' }} />
        <Stack.Screen name="wallet-lab" options={{ title: 'Wallet lab' }} />
      </Stack>
      <StatusBar style="light" />
    </AppProviders>
  )
}
