/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Text, token } from 'nsh'
import { Button } from 'nsh/base'
import { Icon, Label } from '../ui/controls'
import type { Choice, Block } from './conflicts'

export function Code(props: { text: string; tone?: 'current' | 'incoming' | 'base' }) {
  const color = () =>
    props.tone === 'current'
      ? token('diff-removed-background')
      : props.tone === 'incoming'
        ? token('diff-added-background')
        : props.tone === 'base'
          ? token('muted')
          : 'transparent'
  return (
    <If when={props.text.length || props.tone}>
      <View style={{ paddingHorizontal: 17, backgroundColor: color() }}>
        <Text
          style={{
            color: token('foreground'),
            fontFamily: 'monospace',
            fontSize: 14,
            lineHeight: 19
          }}
        >
          {props.text.replace(/\r?\n$/, '') || ' '}
        </Text>
      </View>
    </If>
  )
}
export function Hunk(props: {
  block: Block
  index: number
  chosen?: Choice
  choose: (choice: Choice) => void
}) {
  const choices: Choice[] = ['current', 'incoming', 'both']
  return (
    <View>
      <View
        class="flex-row items-center"
        style={{
          minHeight: 31,
          paddingHorizontal: 12,
          gap: 5,
          flexWrap: 'wrap',
          backgroundColor: token('diff-removed-background')
        }}
      >
        <Label ink="destructive" weight={500} size={12}>{`L${props.block.line}`}</Label>
        <Each of={choices}>
          {(choice) => (
            <Button
              testID={`${choice()}-${props.index}`}
              class="flex-row items-center"
              style={{
                gap: 4,
                height: 24,
                borderRadius: 5,
                paddingHorizontal: 6,
                backgroundColor: props.chosen === choice() ? token('background') : 'transparent'
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
              onPress={() => props.choose(choice())}
            >
              <If when={props.chosen === choice()}>
                <Icon name="Check" size={12} ink="positive" />
              </If>
              <Label size={12} weight={500}>
                {choice() === 'current'
                  ? tr('Accept current')
                  : choice() === 'incoming'
                    ? tr('Accept incoming')
                    : tr('Accept both')}
              </Label>
            </Button>
          )}
        </Each>
      </View>
      <If when={!props.chosen || props.chosen !== 'incoming'}>
        <View style={{ paddingHorizontal: 17 }}>
          <Label size={11} ink="muted-foreground">
            {tr('Current · {{branch}}', { branch: props.block.ours })}
          </Label>
        </View>
        <Code text={props.block.current} tone="current" />
      </If>
      <If when={!props.chosen && props.block.base !== undefined}>
        <View style={{ paddingHorizontal: 17 }}>
          <Label size={11} ink="muted-foreground">
            {tr('Common ancestor')}
          </Label>
        </View>
        <Code text={props.block.base ?? ''} tone="base" />
      </If>
      <If when={!props.chosen || props.chosen !== 'current'}>
        <View style={{ paddingHorizontal: 17 }}>
          <Label size={11} ink="muted-foreground">
            {tr('Incoming · {{branch}}', { branch: props.block.theirs })}
          </Label>
        </View>
        <Code text={props.block.incoming} tone="incoming" />
      </If>
    </View>
  )
}
