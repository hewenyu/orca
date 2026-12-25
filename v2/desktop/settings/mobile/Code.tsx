import { Canvas, View, windowSize, token } from 'nsh'
import { Frame } from '../../ui/dialog'
import { Label } from '../../ui/controls'
import type { ShellProps } from '../../shell/desktop'
import { tr } from '../../i18n/language'
import type { BitMatrix } from 'qrcode'

export function EnlargedCode(props: ShellProps & { matrix: BitMatrix; endpoint: string }) {
  return (
    <Frame app={props.app} title={tr('Pair a phone')} width={632}>
      <Code matrix={props.matrix} large />
      <View class="items-center">
        <Label mono size={13} lines={2}>
          {props.endpoint}
        </Label>
      </View>
    </Frame>
  )
}

export function Code(props: { matrix: BitMatrix; large?: boolean }) {
  const side = () =>
    props.large
      ? Math.max(160, Math.min(544, windowSize().height - 204, windowSize().width - 126))
      : Math.min(288, Math.max(164, windowSize().width - 443))
  return (
    <View class="items-center">
      <View
        style={{
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 12,
          padding: 9,
          backgroundColor: '#ffffff'
        }}
      >
        <Canvas
          style={{ width: side(), height: side(), backgroundColor: '#ffffff' }}
          testID={props.large ? 'pair-qr-large' : 'pair-qr'}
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
    </View>
  )
}
