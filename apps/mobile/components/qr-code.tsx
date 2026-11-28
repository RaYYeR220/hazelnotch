import makeQr from 'qrcode-generator'
import { memo, useMemo } from 'react'
import { View } from 'react-native'

/**
 * A QR code drawn with plain Views: no native module, so adding it never forces a native rebuild.
 * Each row's consecutive dark modules are merged into one View to keep the view count low.
 */
export const QrCode = memo(function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const { cell, count, runs } = useMemo(() => {
    const qr = makeQr(0, 'M')
    qr.addData(value)
    qr.make()
    const n = qr.getModuleCount()
    const quiet = 4
    const total = n + quiet * 2
    const out: { col: number; len: number; row: number }[] = []
    for (let row = 0; row < n; row++) {
      let col = 0
      while (col < n) {
        if (!qr.isDark(row, col)) {
          col++
          continue
        }
        let len = 1
        while (col + len < n && qr.isDark(row, col + len)) len++
        out.push({ col: col + quiet, len, row: row + quiet })
        col += len
      }
    }
    return { cell: size / total, count: total, runs: out }
  }, [size, value])

  return (
    <View
      accessibilityLabel={`QR code for ${value}`}
      accessible
      style={{ backgroundColor: '#ffffff', borderRadius: 8, height: cell * count, width: cell * count }}
    >
      {runs.map((r) => (
        <View
          key={`${r.row}-${r.col}`}
          style={{
            backgroundColor: '#000000',
            height: cell + 0.5,
            left: r.col * cell,
            position: 'absolute',
            top: r.row * cell,
            width: r.len * cell + 0.5,
          }}
        />
      ))}
    </View>
  )
})
