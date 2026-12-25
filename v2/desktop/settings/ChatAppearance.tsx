/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { Text, View, token } from 'nsh'
import { Slider } from 'nsh/base'
import { chatAppearance } from '../chat/appearance'
import { tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { Action, Label } from '../ui/controls'
import { Group, Line, LocalToggle, LocalPick, Segments, Adjust } from './controls'

const codeSample = 'const fontFamily = "Sunshine"'

export function ChatAppearanceSettings(props: ShellProps) {
  const { app } = props
  const d = app.prefs.device
  const face = chatAppearance(app)
  return (
    <Group title="Appearance">
      <LocalToggle
        first
        app={app}
        name="chatMatchTerminal"
        title="Match terminal interface"
        description="Keep chat fonts and colors in sync with your terminal."
      />
      <Line title="Contrast" description="Adjust text brightness against the chat background.">
        <View class="flex-row items-center" style={{ gap: 8 }}>
          <Label size={12} ink="muted-foreground">
            {tr('Softer')}
          </Label>
          <Slider
            testID="chat-contrast"
            value={d.size('chatContrast')}
            min={50}
            max={150}
            step={1}
            accessibilityLabel={tr('Contrast')}
            style={{ width: 114, height: 24 }}
            trackStyle={{ height: 6, borderRadius: 3, backgroundColor: token('muted') }}
            indicatorStyle={{ height: 6, borderRadius: 3, backgroundColor: token('foreground') }}
            thumbStyle={{
              width: 16,
              height: 16,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: token('foreground'),
              backgroundColor: token('card')
            }}
            onChange={({ value }) => {
              if (typeof value === 'number') {
                d.adjust('chatContrast', value)
              }
            }}
          />
          <Label size={12} ink="muted-foreground">
            {tr('Sharper')}
          </Label>
          <Label size={12}>{String(d.size('chatContrast'))}</Label>
        </View>
      </Line>
      <If when={!face().match}>
        <Line
          title="Font family"
          description="Font used for messages, activity, and the message box."
        >
          <LocalPick app={app} name="chatFont" />
        </Line>
      </If>
      <View
        testID="chat-type-preview"
        style={{
          gap: 3,
          borderColor: token('border'),
          borderWidth: 1,
          borderRadius: 10,
          paddingVertical: 8,
          paddingHorizontal: 12,
          backgroundColor: face().background,
          marginVertical: 5
        }}
      >
        <Text style={face().prose}>{tr('The quick brown fox jumps over the lazy dog.')}</Text>
        <Text style={face().code}>{codeSample}</Text>
        <Text style={face().prose}>
          {tr('Longer replies wrap cleanly at your chosen line height.')}
        </Text>
      </View>
      <If when={!face().match}>
        <Line title="Text size" description="Applies to messages, activity and input.">
          <Adjust app={app} name="chatSize" unit=" px" />
        </Line>
        <Line
          title="Code text size"
          description="Code blocks, inline code, commands and tool output."
        >
          <Adjust app={app} name="chatCode" unit=" px" />
        </Line>
        <Line title="Line height" description="Line spacing for message paragraphs and lists.">
          <Adjust app={app} name="chatLine" divisor={10} />
        </Line>
      </If>
      <Line title="Width" description="Limit the width of messages and the message box.">
        <Segments
          value={d.choice('chatWidth')}
          id="chat-width"
          choices={[
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'wide', label: 'Wide' },
            { value: 'full', label: 'Full' }
          ]}
          change={(v) => d.choose('chatWidth', v)}
        />
      </Line>
      <Line title="Reset chat appearance" description="Restore the defaults above.">
        <Action
          testID="chat-reset-appearance"
          label={tr('Reset')}
          onPress={d.resetChatAppearance}
        />
      </Line>
    </Group>
  )
}
