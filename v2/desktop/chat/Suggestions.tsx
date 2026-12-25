/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { token, View } from 'nsh'
import { Button } from 'nsh/base'
import { selection, elevation } from '../ui/surfaces'
import { Icon, Label } from '../ui/controls'
import type { Completions } from './completion'

export function Suggestions(props: { list: Completions }) {
  const { list } = props
  return (
    <If when={list.entries().length}>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: '100%',
          marginBottom: 5,
          zIndex: 12,
          backgroundColor: token('popover'),
          boxShadow: elevation.floating,
          padding: 5,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: token('border')
        }}
        testID="chat-suggestions"
      >
        <Each of={list.entries().slice(list.start(), list.start() + 5)}>
          {(choice, index) => (
            <Button
              testID={`chat-suggestion-${index()}`}
              class="flex-row items-center"
              style={{
                minHeight: 32,
                paddingHorizontal: 7,
                gap: 8,
                borderRadius: 6,
                ...selection(list.index() === index() + list.start())
              }}
              hoverStyle={{ backgroundColor: token('hover') }}
              onPress={() => list.choose(choice())}
            >
              <Icon
                name={
                  choice().file
                    ? 'File'
                    : choice().command?.kind === 'skill'
                      ? 'Sparkles'
                      : 'Command'
                }
                size={13}
              />
              <Label size={12}>{choice().label}</Label>
              <If when={choice().description}>
                <View class="flex-1 min-w-0">
                  <Label size={12} ink="muted-foreground">
                    {choice().description}
                  </Label>
                </View>
              </If>
            </Button>
          )}
        </Each>
      </View>
    </If>
  )
}
