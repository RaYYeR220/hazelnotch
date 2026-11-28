import { CameraView, useCameraPermissions } from 'expo-camera'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { Body, Button, Card, Heading, Notice, Screen, Small } from '@/components/ui'
import { theme } from '@/constants/theme'
import { parseCircleLink } from '@/features/hazelnotch/chain'

const FRAME = 240

// Scans a circle invite QR (hazelnotch://circle/<address>) and opens that circle, where you can join a
// forming circle or vouch for one of its members. A pasted link or address works too.
export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions()
  const [scanned, setScanned] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const handled = useRef(false)
  const router = useRouter()

  function open(text: string) {
    const circle = parseCircleLink(text)
    if (!circle) return false
    router.replace({ params: { id: circle }, pathname: '/circle/[id]' })
    return true
  }

  const manual = (
    <Card small>
      <Small>Or paste a circle link or address</Small>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setTyped}
        onSubmitEditing={() => open(typed)}
        placeholder="hazelnotch://circle/…"
        placeholderTextColor={theme.color.ink3}
        style={styles.input}
        value={typed}
      />
      <Button disabled={!parseCircleLink(typed)} onPress={() => open(typed)} title="Open circle" variant="secondary" />
    </Card>
  )

  if (!permission) {
    return (
      <Screen>
        <Body muted>Checking camera permission…</Body>
      </Screen>
    )
  }

  if (!permission.granted) {
    return (
      <Screen>
        <Card>
          <Heading>Camera access</Heading>
          <Body muted>Hazelnotch uses the camera to scan circle invite QR codes.</Body>
          <Button title="Allow camera" onPress={() => void requestPermission()} />
        </Card>
        {manual}
      </Screen>
    )
  }

  return (
    <View style={styles.fill}>
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        facing="back"
        onBarcodeScanned={({ data }) => {
          if (handled.current) return
          handled.current = true
          setScanned(data)
          open(data)
        }}
        style={styles.fill}
      />
      {/* viewfinder: four jade corners on a hairline square */}
      <View pointerEvents="none" style={styles.frameWrap}>
        <View style={styles.frame}>
          <View style={[styles.corner, { borderLeftWidth: 3, borderTopWidth: 3, left: -1, top: -1 }]} />
          <View style={[styles.corner, { borderRightWidth: 3, borderTopWidth: 3, right: -1, top: -1 }]} />
          <View style={[styles.corner, { borderBottomWidth: 3, borderLeftWidth: 3, bottom: -1, left: -1 }]} />
          <View style={[styles.corner, { borderBottomWidth: 3, borderRightWidth: 3, bottom: -1, right: -1 }]} />
        </View>
      </View>
      <View style={styles.overlay}>
        <Card small>
          {scanned && !parseCircleLink(scanned) ? (
            <>
              <Notice text={`That QR is not a Hazelnotch circle: ${scanned.slice(0, 80)}`} tone="danger" />
              <Button
                title="Scan again"
                variant="secondary"
                onPress={() => {
                  handled.current = false
                  setScanned(null)
                }}
              />
            </>
          ) : (
            <>
              <Heading>Scan a circle invite</Heading>
              <Small>Point the camera at the QR on a friend&apos;s circle screen to join or vouch.</Small>
            </>
          )}
        </Card>
        {manual}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  corner: { borderColor: theme.color.jade, borderRadius: 4, height: 34, position: 'absolute', width: 34 },
  fill: { backgroundColor: theme.color.bg, flex: 1 },
  frame: {
    borderColor: theme.color.line2,
    borderRadius: theme.radius.cell,
    borderWidth: 1,
    height: FRAME,
    width: FRAME,
  },
  frameWrap: { alignItems: 'center', left: 0, position: 'absolute', right: 0, top: 70 },
  input: {
    backgroundColor: theme.color.cell,
    borderColor: theme.color.line2,
    borderRadius: theme.radius.btn,
    borderWidth: 1,
    color: theme.color.ink,
    fontFamily: theme.font.mono,
    fontSize: 13,
    paddingHorizontal: theme.space.md,
    paddingVertical: 12,
  },
  overlay: {
    bottom: theme.space.lg,
    gap: theme.space.sm,
    left: theme.space.lg,
    position: 'absolute',
    right: theme.space.lg,
  },
})
