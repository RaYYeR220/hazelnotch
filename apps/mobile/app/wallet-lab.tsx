import { ScrollView, StyleSheet, View } from 'react-native'
import { AccountFeatureIndex } from '@/features/account/account-feature-index'
import { NetworkFeatureIndex } from '@/features/network/network-feature-index'
import { theme } from '@/constants/theme'

// The template's Seeker Connect demo (connect, sign in, sign message, sign + send a devnet memo),
// kept as a dev screen to smoke-test the wallet round trip in a built APK. Not product UI.
export default function WalletLabScreen() {
  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.screen}>
      <View style={styles.paper}>
        <AccountFeatureIndex />
        <NetworkFeatureIndex />
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: theme.space.lg },
  // the template's demo components are styled for a light background
  paper: { backgroundColor: '#ffffff', borderRadius: theme.radius.cell, gap: 16, padding: theme.space.md },
  screen: { backgroundColor: theme.color.bg, flex: 1 },
})
