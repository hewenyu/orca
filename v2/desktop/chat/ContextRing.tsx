/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { tr } from '../i18n/language'
import { computed, Image, token } from 'nsh'
import { Menu } from 'nsh/desktop'
import { Button } from 'nsh/base'
import { selectStructuredAgentSessionContextUsage } from '../../../src/shared/agent-session/conversation-context/structured-agent-session-context-usage'
import { Hint } from '../ui/controls'
import type { ChatProps } from './session'

function ring(value: number) {
  const arc = Math.min(100, Math.max(0, value)) * Math.PI * 0.2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="3"><circle cx="12" cy="12" r="10" opacity=".18"/><circle cx="12" cy="12" r="10" stroke-dasharray="${arc} 63" transform="rotate(-90 12 12)"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
export function ContextRing(props: ChatProps) {
  const { chat } = props
  const { state, menu } = chat
  const usage = computed(() =>
    selectStructuredAgentSessionContextUsage(
      state().items,
      menu.options()?.contextUsage,
      state().epoch,
      state().liveContextUsage
    )
  )
  const percentage = () => usage()?.percentage ?? 0
  const summary = computed(() => {
    const value = usage()
    if (!value) {
      return ''
    }
    const count =
      value.usedTokens !== null && value.windowTokens !== null
        ? tr(' · {{used}} / {{total}} tokens', {
            used: value.usedTokens,
            total: value.windowTokens
          })
        : ''
    return [
      tr(value.estimated ? 'About {{percent}}% context used' : '{{percent}}% context used', {
        percent: value.percentage
      }),
      count
    ].join('')
  })
  function details() {
    const value = usage()
    if (!value) {
      return
    }
    chat.app.run(
      Menu.popup([
        { label: summary(), disabled: true },
        ...value.categories.map((row) => ({
          label: `${row.name} · ${row.tokens}${row.deferred ? ' (on demand)' : ''}`,
          disabled: true
        }))
      ])
    )
  }
  return (
    <If when={usage()}>
      <Button
        testID="chat-context"
        tooltip={<Hint text={summary()} />}
        accessibilityLabel={summary()}
        onPress={details}
        style={{
          height: 24,
          width: 24,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6
        }}
        hoverStyle={{ backgroundColor: token('hover') }}
      >
        <Image
          src={ring(percentage())}
          style={{
            width: 15,
            height: 15,
            tintColor: token(
              percentage() >= 95
                ? 'destructive'
                : percentage() >= 80
                  ? 'notice'
                  : 'muted-foreground'
            )
          }}
        />
      </Button>
    </If>
  )
}
