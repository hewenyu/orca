import { Canvas, View, windowSize } from 'nsh'
import type { BitMatrix } from 'qrcode'

export function Code(props: { matrix: BitMatrix }) {
  const side = () => Math.min(320, Math.max(174, windowSize().width - 435))
  return (
    <View class="items-center">
      <Canvas
        style={{ width: side(), height: side(), backgroundColor: '#ffffff' }}
        testID="pair-qr"
        accessibilityLabel="Sunshine Mobile"
        draw={(cx, box) => {
          const { size, data } = props.matrix
          const pitch = Math.floor(Math.min(box.width, box.height) / (size + 8))
          const x = Math.floor((box.width - pitch * size) / 2)
          const y = Math.floor((box.height - pitch * size) / 2)
          cx.fillStyle = '#ffffff'
          cx.fillRect(0, 0, box.width, box.height)
          cx.fillStyle = '#000000'
          for (let row = 0; row < size; row++) {
            let start = -1
            for (let col = 0; col <= size; col++) {
              if (col < size && data[row * size + col]) {
                if (start < 0) {
                  start = col
                }
              } else if (start >= 0) {
                cx.fillRect(x + start * pitch, y + row * pitch, (col - start) * pitch, pitch)
                start = -1
              }
            }
          }
        }}
      />
    </View>
  )
}
