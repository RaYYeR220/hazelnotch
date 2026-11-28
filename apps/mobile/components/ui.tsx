import { PropsWithChildren, ReactNode } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { theme } from '@/constants/theme'

// Minimal placeholder primitives so the route shells look coherent before the real design lands.

export function Screen({ children, scroll = true }: PropsWithChildren<{ scroll?: boolean }>) {
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.screen}>
      {scroll ? <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView> : children}
    </SafeAreaView>
  )
}

export function Card({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function Title({ children }: PropsWithChildren) {
  return <Text style={styles.title}>{children}</Text>
}

export function Heading({ children }: PropsWithChildren) {
  return <Text style={styles.heading}>{children}</Text>
}

export function Body({ children, muted, style }: PropsWithChildren<{ muted?: boolean; style?: TextStyle }>) {
  return <Text style={[styles.body, muted && styles.muted, style]}>{children}</Text>
}

export function Row({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[styles.row, style]}>{children}</View>
}

export function Small({ children, muted = true, style }: PropsWithChildren<{ muted?: boolean; style?: TextStyle }>) {
  return <Text style={[styles.small, muted && styles.muted, style]}>{children}</Text>
}

/** Opens an explorer (or any) URL in the browser. */
export function LinkText({ children, url, style }: PropsWithChildren<{ url: string; style?: TextStyle }>) {
  return (
    <Text accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={[styles.link, style]}>
      {children}
    </Text>
  )
}

/** One line of feedback after an action: what happened, and the transaction to look at. */
export function Notice({
  text,
  tone = 'muted',
  url,
}: {
  text: string
  tone?: 'muted' | 'success' | 'danger'
  url?: string
}) {
  const color =
    tone === 'success' ? theme.color.success : tone === 'danger' ? theme.color.danger : theme.color.textMuted
  return (
    <Text style={[styles.small, { color }]}>
      {text}
      {url ? (
        <>
          {' '}
          <Text accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={styles.link}>
            View on explorer
          </Text>
        </>
      ) : null}
    </Text>
  )
}

export function Divider() {
  return <View style={styles.divider} />
}

export function Button({
  disabled,
  loading,
  onPress,
  title,
  variant = 'primary',
  icon,
}: {
  disabled?: boolean
  loading?: boolean
  onPress: () => void
  title: string
  variant?: 'primary' | 'secondary'
  icon?: ReactNode
}) {
  const primary = variant === 'primary'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : styles.buttonSecondary,
        (disabled || loading) && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      {loading ? <ActivityIndicator color={primary ? theme.color.accentText : theme.color.text} /> : icon}
      <Text style={[styles.buttonText, primary ? styles.buttonTextPrimary : styles.buttonTextSecondary]}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  body: { color: theme.color.text, fontSize: theme.font.body, lineHeight: 21 },
  button: {
    alignItems: 'center',
    borderRadius: theme.radius.md,
    flexDirection: 'row',
    gap: theme.space.sm,
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: theme.space.lg,
  },
  buttonDisabled: { opacity: 0.45 },
  buttonPressed: { opacity: 0.8 },
  buttonPrimary: { backgroundColor: theme.color.accent },
  buttonSecondary: { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border, borderWidth: 1 },
  buttonText: { fontSize: theme.font.body, fontWeight: '600' },
  buttonTextPrimary: { color: theme.color.accentText },
  buttonTextSecondary: { color: theme.color.text },
  card: {
    backgroundColor: theme.color.surface,
    borderColor: theme.color.border,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    gap: theme.space.sm,
    padding: theme.space.lg,
  },
  content: { gap: theme.space.lg, padding: theme.space.lg, paddingBottom: theme.space.xxl },
  divider: { backgroundColor: theme.color.border, height: StyleSheet.hairlineWidth },
  heading: { color: theme.color.text, fontSize: theme.font.heading, fontWeight: '600' },
  link: { color: theme.color.accent, textDecorationLine: 'underline' },
  muted: { color: theme.color.textMuted },
  small: { color: theme.color.text, fontSize: theme.font.small, lineHeight: 18 },
  row: { alignItems: 'center', flexDirection: 'row', gap: theme.space.md, justifyContent: 'space-between' },
  screen: { backgroundColor: theme.color.bg, flex: 1 },
  title: { color: theme.color.text, fontSize: theme.font.title, fontWeight: '700', letterSpacing: -0.3 },
})
