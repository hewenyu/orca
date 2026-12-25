import { pickImage } from '../image'
import { Image, signal, Storage, cleanup } from 'nsh'
import { Button } from 'nsh/base'
import { Menu, type MenuItem } from 'nsh/desktop'
import type { ShellProps } from '../../shell/desktop'
import { tr } from '../../i18n/language'

const customKey = 'desktop.pet.v1'
const maximum = 2 * 1024 * 1024

function companion(rabbit: boolean, blink: boolean) {
  const color = rabbit ? '#F5E8D4' : '#F3AB62'
  const ears = rabbit
    ? '<ellipse cx="21" cy="20" rx="7" ry="17" transform="rotate(-12 21 20)"/><ellipse cx="43" cy="20" rx="7" ry="17" transform="rotate(12 43 20)"/>'
    : '<path d="M12 36 11 14Q11 11 14 13L27 23M37 23 50 13Q53 11 53 14L52 36"/>'
  const eyes = blink
    ? '<path d="M20 37h6m12 0h6" />'
    : '<path d="M23 35v3m18-3v3" stroke-width="4"/>'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 64 64">
  <g fill="${color}" stroke="#503227" stroke-width="2.3" stroke-linecap="round">${ears}
  <path d="M10 41C10 28 18 20 32 20S54 28 54 41Q54 55 32 55T10 41Z"/>
  <path d="M18 48q-9 0-8 8c1 6 14 6 15-1q0-7-7-7ZM46 48q9 0 8 8c-1 6-14 6-15-1q0-7 7-7Z"/>
  <path d="M28 43q2 3 4 0 2 3 4 0M31 40h2" fill="none"/>
  <path d="M16 42h4m24 0h4" stroke="#E08277" stroke-width="3"/>${eyes}</g></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
const icons = [
  [companion(false, false), companion(false, true)],
  [companion(true, false), companion(true, true)]
]
export function Pet(props: ShellProps) {
  const { app } = props
  const d = app.prefs.device
  const custom = signal('')
  const blink = signal(false)
  let closed = false
  let reset: ReturnType<typeof setTimeout> | undefined
  const timer = setInterval(() => {
    blink.set(true)
    reset = setTimeout(() => blink.set(false), 180)
  }, 4700)
  cleanup(() => {
    closed = true
    clearInterval(timer)
    clearTimeout(reset)
  })
  void Storage.getItem(customKey)
    .then((value) => {
      if (
        !closed &&
        value &&
        !custom() &&
        value.length < maximum * 1.4 &&
        /^data:image\/(jpeg|png|webp|gif);base64,/.test(value)
      ) {
        custom.set(value)
      }
    })
    .catch(app.fail)
  const source = () =>
    d.choice('companion') === 'custom' && custom()
      ? custom()
      : icons[d.choice('companion') === 'rabbit' ? 1 : 0][blink() ? 1 : 0]
  async function upload() {
    const uri = await pickImage(maximum)
    if (!uri) {
      return
    }
    await Storage.setItem(customKey, uri)
    custom.set(uri)
    d.choose('companion', 'custom')
  }
  function menu() {
    const items: MenuItem[] = [
      ...['cat', 'rabbit', ...(custom() ? ['custom'] : [])].map((name) => ({
        label: tr(name === 'cat' ? 'Cat' : name === 'rabbit' ? 'Rabbit' : 'Custom image'),
        checked: name === d.choice('companion'),
        onSelect: () => d.choose('companion', name)
      })),
      { type: 'separator' },
      { label: tr('Upload image…'), onSelect: () => app.run(upload()) },
      { label: tr('Hide pet'), onSelect: () => d.enable('pet', false) }
    ]
    app.run(Menu.popup(items))
  }
  return (
    <Button
      testID="pet"
      onPress={menu}
      onContextMenu={menu}
      accessibilityLabel={tr('Pet')}
      style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}
    >
      <Image src={source()} style={{ width: 22, height: 22 }} />
    </Button>
  )
}
