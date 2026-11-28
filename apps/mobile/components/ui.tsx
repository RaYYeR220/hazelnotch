import { PropsWithChildren } from 'react'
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
import { Edge, SafeAreaView } from 'react-native-safe-area-context'
import { theme } from '@/constants/theme'

// The V03 kit: graphite ground, hairline cards, Satoshi type, one jade action per screen.
const c = theme.color
const f = theme.font

export function Screen({
  children,
  edges = ['bottom', 'left', 'right'],
  scroll = true,
}: PropsWithChildren<{ edges?: Edge[]; scroll?: boolean }>) {
  return (
    <SafeAreaView edges={edges} style={styles.screen}>
      {scroll ? <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView> : children}
    </SafeAreaView>
  )
}

export function Card({ children, small, style }: PropsWithChildren<{ small?: boolean; style?: ViewStyle }>) {
  return <View style={[styles.card, small && styles.cardSm, style]}>{children}</View>
}

export function Title({ children, style }: PropsWithChildren<{ style?: TextStyle }>) {
  return <Text style={[styles.title, style]}>{children}</Text>
}

export function Heading({ children, style }: PropsWithChildren<{ style?: TextStyle }>) {
  return <Text style={[styles.heading, style]}>{children}</Text>
}

/** A big tabular number: the credit line, a countdown, a balance. */
export function Display({
  children,
  size = theme.size.display,
  style,
}: PropsWithChildren<{ size?: number; style?: TextStyle }>) {
  return (
    <Text style={[styles.display, { fontSize: size, letterSpacing: -0.04 * size, lineHeight: size * 1.05 }, style]}>
      {children}
    </Text>
  )
}

export function Body({ children, muted, style }: PropsWithChildren<{ muted?: boolean; style?: TextStyle }>) {
  return <Text style={[styles.body, muted && styles.ink2, style]}>{children}</Text>
}

export function Small({ children, muted = true, style }: PropsWithChildren<{ muted?: boolean; style?: TextStyle }>) {
  return <Text style={[styles.small, muted && styles.ink2, style]}>{children}</Text>
}

/** Addresses, amounts in running text, counts. */
export function Mono({ children, style }: PropsWithChildren<{ style?: TextStyle }>) {
  return <Text style={[styles.mono, style]}>{children}</Text>
}

export function Row({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[styles.row, style]}>{children}</View>
}

export function Divider() {
  return <View style={styles.divider} />
}

export function Button({
  disabled,
  loading,
  onPress,
  right,
  title,
  variant = 'primary',
}: {
  disabled?: boolean
  loading?: boolean
  onPress: () => void
  /** Small mono text after the title, e.g. the amount. */
  right?: string
  title: string
  /** primary: jade · secondary: hairline outline · done: jade outline, for a finished action */
  variant?: 'primary' | 'secondary' | 'done'
}) {
  const primary = variant === 'primary'
  const done = variant === 'done'
  const ink = primary ? c.onJade : done ? c.jadeHi : c.ink
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : done ? styles.buttonDone : styles.buttonSecondary,
        primary && pressed && { backgroundColor: c.jadeHi },
        !primary && pressed && { borderColor: c.ink2 },
        disabled && !done && styles.buttonDisabled,
      ]}
    >
      {loading ? <ActivityIndicator color={ink} size="small" /> : null}
      <Text style={[styles.buttonText, { color: ink }]}>{title}</Text>
      {right ? <Text style={[styles.buttonRight, { color: ink }]}>{right}</Text> : null}
    </Pressable>
  )
}

type ChipTone = 'neutral' | 'signed' | 'due' | 'danger' | 'live'

/** Status pill. `due` carries an amber dot, `live` a jade one, `signed` is the jade-washed SAS state. */
export function Chip({ label, onPress, tone = 'neutral' }: { label: string; onPress?: () => void; tone?: ChipTone }) {
  const dot = tone === 'due' ? c.amber : tone === 'live' ? c.jade : null
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={[
        styles.chip,
        tone === 'signed' && { backgroundColor: c.jadeWash, borderColor: c.jadeLine },
        tone === 'danger' && { backgroundColor: c.redWash, borderColor: 'rgba(255,99,89,0.4)' },
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text
        style={[
          styles.chipText,
          tone === 'signed' && { color: c.jadeHi },
          tone === 'danger' && { color: c.red },
          (tone === 'due' || tone === 'live') && { color: c.ink },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

/** Opens an explorer (or any) URL in the browser. */
export function LinkText({ children, style, url }: PropsWithChildren<{ style?: TextStyle; url: string }>) {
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
  const color = tone === 'success' ? c.jadeHi : tone === 'danger' ? c.red : c.ink2
  return (
    <Text style={[styles.small, { color }]}>
      {text}
      {url ? (
        <>
          {' '}
          <Text accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={styles.link}>
            View on explorer ↗
          </Text>
        </>
      ) : null}
    </Text>
  )
}

/** The Hazelnotch mark: a ring with three notches cut in it. */
export function Mark({ size = 22 }: { size?: number }) {
  const u = size / 22
  const tick = (left: number, height: number) => (
    <View
      style={{
        backgroundColor: c.jade,
        borderRadius: 0.8 * u,
        height: height * u + 1.6 * u,
        left: (left - 0.8) * u,
        position: 'absolute',
        top: (6.5 - 0.8) * u,
        width: 1.6 * u,
      }}
    />
  )
  return (
    <View style={{ height: size, width: size }}>
      <View
        style={{
          borderColor: c.ink,
          borderRadius: size,
          borderWidth: 1.4 * u,
          height: 20.7 * u,
          left: 0.65 * u,
          position: 'absolute',
          top: 0.65 * u,
          width: 20.7 * u,
        }}
      />
      {tick(8, 9)}
      {tick(11, 9)}
      {tick(14, 6)}
    </View>
  )
}

export type NotchState = 'kept' | 'fresh' | 'late' | 'empty' | 'missed'

/**
 * Notches as thin vertical ticks: ink for kept, jade for one just cut, ink2 for late or covered,
 * a dashed hairline for not-yet-due, red for missed.
 */
export function Notches({ height = 28, states }: { height?: number; states: NotchState[] }) {
  return (
    <View style={[styles.notches, { height }]}>
      {states.map((s, i) => (
        <View key={i} style={styles.notchSlot}>
          {s === 'empty' ? (
            <View style={{ alignItems: 'center', gap: 3, height, overflow: 'hidden' }}>
              {Array.from({ length: Math.ceil(height / 5) }, (_, k) => (
                <View key={k} style={{ backgroundColor: c.line2, borderRadius: 1, height: 2, width: 2.25 }} />
              ))}
            </View>
          ) : (
            <View
              style={{
                backgroundColor: s === 'fresh' ? c.jade : s === 'missed' ? c.red : s === 'late' ? c.ink2 : c.ink,
                borderRadius: 1.2,
                height,
                width: 2.25,
              }}
            />
          )}
        </View>
      ))}
    </View>
  )
}

/** "Your next pot": jade up-front share, hatched held-back share, a sliver of reserve. */
export function PotMeter({ fee, holdback, upfront }: { fee: bigint; holdback: bigint; upfront: bigint }) {
  const total = Number(upfront + holdback + fee) || 1
  const pct = (v: bigint) => (Number(v) / total) * 100
  return (
    <View style={styles.meter}>
      {upfront > 0n ? (
        <View
          style={[
            styles.meterPart,
            { backgroundColor: c.jade, flexBasis: 0, flexGrow: pct(upfront) },
            styles.meterLeft,
          ]}
        />
      ) : null}
      {holdback > 0n ? (
        <View
          style={[
            styles.meterPart,
            styles.hatch,
            { flexBasis: 0, flexGrow: pct(holdback) },
            upfront === 0n && styles.meterLeft,
          ]}
        >
          {Array.from({ length: 60 }, (_, k) => (
            <View key={k} style={[styles.hatchLine, { left: k * 5 - 8 }]} />
          ))}
        </View>
      ) : null}
      {fee > 0n ? (
        <View
          style={[
            styles.meterPart,
            { backgroundColor: c.ink3, flexBasis: 0, flexGrow: Math.max(pct(fee), 1) },
            styles.meterRight,
          ]}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { color: c.ink, fontFamily: f.regular, fontSize: theme.size.body, lineHeight: 22 },
  button: {
    alignItems: 'center',
    borderRadius: theme.radius.btn,
    flexDirection: 'row',
    gap: 10,
    height: 50,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  buttonDisabled: { opacity: 0.4 },
  buttonDone: { borderColor: 'rgba(60,203,143,0.35)', borderWidth: 1 },
  buttonPrimary: { backgroundColor: c.jade },
  buttonRight: { fontFamily: f.mono, fontSize: 12, opacity: 0.75 },
  buttonSecondary: { borderColor: c.line2, borderWidth: 1 },
  buttonText: { fontFamily: f.medium, fontSize: 15 },
  card: {
    backgroundColor: c.card,
    borderColor: c.line2,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    gap: theme.space.md,
    padding: theme.space.xl,
  },
  cardSm: { borderRadius: theme.radius.cardSm, borderColor: c.line, padding: 18 },
  chip: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderColor: c.line2,
    borderRadius: theme.radius.chip,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  chipText: { color: c.ink2, fontFamily: f.regular, fontSize: 12 },
  content: { gap: theme.space.lg, padding: theme.space.lg, paddingBottom: 40 },
  display: { color: c.ink, fontFamily: f.medium, fontVariant: ['tabular-nums'] },
  divider: { backgroundColor: c.line, height: StyleSheet.hairlineWidth },
  dot: { borderRadius: 3, height: 6, width: 6 },
  hatch: { borderColor: 'rgba(242,241,236,0.16)', borderWidth: 1, overflow: 'hidden' },
  hatchLine: {
    backgroundColor: 'rgba(242,241,236,0.38)',
    height: 30,
    position: 'absolute',
    top: -9,
    transform: [{ rotate: '45deg' }],
    width: 1.5,
  },
  heading: { color: c.ink, fontFamily: f.medium, fontSize: theme.size.heading, letterSpacing: -0.2 },
  ink2: { color: c.ink2 },
  link: { color: c.jadeHi },
  meter: { flexDirection: 'row', gap: 3, height: 12 },
  meterLeft: { borderBottomLeftRadius: 5, borderTopLeftRadius: 5 },
  meterPart: { height: '100%' },
  meterRight: { borderBottomRightRadius: 5, borderTopRightRadius: 5 },
  mono: { color: c.ink3, fontFamily: f.mono, fontSize: 12 },
  notchSlot: { alignItems: 'center', width: 12 },
  notches: { alignItems: 'flex-end', flexDirection: 'row', gap: 6 },
  row: { alignItems: 'center', flexDirection: 'row', gap: theme.space.md, justifyContent: 'space-between' },
  screen: { backgroundColor: c.bg, flex: 1 },
  small: { color: c.ink, fontFamily: f.regular, fontSize: theme.size.small, lineHeight: 19 },
  title: {
    color: c.ink,
    fontFamily: f.medium,
    fontSize: theme.size.title,
    letterSpacing: -0.04 * theme.size.title,
    lineHeight: theme.size.title * 1.08,
  },
})
