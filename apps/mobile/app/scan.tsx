import { CameraView, useCameraPermissions } from 'expo-camera'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'
import { Body, Button, Card, Heading, Notice, Screen, Small } from '@/components/ui'
import { theme } from '@/constants/theme'
import { parseCircleLink } from '@/features/hazelnotch/chain'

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
    <Card>
      <Small>Or paste a circle link or address</Small>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        onChangeText={setTyped}
        onSubmitEditing={() => open(typed)}
        placeholder="hazelnotch://circle/…"
        placeholderTextColor={theme.color.textMuted}
        style={styles.input}
        value={typed}
      />
      <Button disabled={!parseCircleLink(typed)} onPress={() => open(typed)} title="Open circle" variant="secondary" />
    </Card>
  )

  if (!permission) {
    return (
      <Screen>
        <Body muted>Checking camera permission...</Body>
      </Screen>
    )
  }

  if (!permission.granted) {
    return (
      <Screen>
        <Card>
          <Heading>Camera access</Heading>
          <Body muted>Hazelnotch needs the camera to scan circle invite QR codes.</Body>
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
          if (!open(data)) {
            // not a circle: let the user see what it was and scan again
          }
        }}
        style={styles.fill}
      />
      <View style={styles.overlay}>
        <Card>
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
            <Body muted>Point the camera at a circle invite QR.</Body>
          )}
        </Card>
        {manual}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { backgroundColor: theme.color.bg, flex: 1 },
  input: {
    backgroundColor: theme.color.surfaceRaised,
    borderColor: theme.color.border,
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    color: theme.color.text,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
  },
  overlay: {
    bottom: theme.space.xl,
    gap: theme.space.sm,
    left: theme.space.lg,
    position: 'absolute',
    right: theme.space.lg,
  },
})
