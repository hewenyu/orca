/* oxlint-disable react/jsx-no-undef -- NSH compiles If. */
import { View, type JSX } from 'nsh'
import { tr } from '../../i18n/language'
import { Icon, Label, type Glyph } from '../../ui/controls'
import { Group } from '../controls'

export function Section(props: {
  title: string
  note?: string
  icon?: Glyph
  action?: JSX.Element
  children: JSX.Element
}) {
  return (
    <View style={{ gap: 13 }}>
      <View class="flex-row items-center" style={{ gap: 12 }}>
        <View style={{ gap: 4, flex: 1 }}>
          <View class="flex-row items-center" style={{ gap: 7 }}>
            <If when={props.icon}>
              {(name) => <Icon name={name()} ink="muted-foreground" size={16} />}
            </If>
            <Label weight={600} size={15} grow lines={2}>
              {tr(props.title)}
            </Label>
          </View>
          <If when={props.note}>
            {(text) => (
              <Label size={13} ink="muted-foreground" lines={5}>
                {tr(text())}
              </Label>
            )}
          </If>
        </View>
        {props.action}
      </View>
      <Group>{props.children}</Group>
    </View>
  )
}
export function Empty(props: { title: string }) {
  return (
    <View class="items-center" style={{ paddingTop: 14, paddingBottom: 6 }}>
      <Label ink="muted-foreground" lines={3}>
        {tr(props.title)}
      </Label>
    </View>
  )
}
