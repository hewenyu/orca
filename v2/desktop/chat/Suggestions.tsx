/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { token, View } from 'nsh'
import { Button } from 'nsh/base'
import { Icon, Label } from '../ui/controls'
import type { Completions } from './completion'

export function Suggestions(props: { list: Completions }) {
  const { list } = props
  return (
    <If when={list.entries().length}>
      <View
        style={{ padding: 5, borderRadius: 10, borderWidth: 1, borderColor: token('border') }}
        testID="chat-suggestions"
      >
        <Each of={list.entries().slice(list.start(), list.start() + 5)}>
          {(choice, index) => (
            <Button
              testID={`chat-suggestion-${index()}`}
              class="flex-row items-center"
              style={{
                height: 32,
                paddingHorizontal: 7,
                gap: 8,
                borderRadius: 6,
                backgroundColor:
                  list.index() === index() + list.start() ? token('muted') : 'transparent'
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
