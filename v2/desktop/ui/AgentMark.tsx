/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { Image, token } from 'nsh'
import { Icon, type Glyph } from './controls'
import { agentMarks } from './agents.generated'

export function agentImage(agent: string | undefined, size: number) {
  if (agent === 'antigravity') {
    return agentMarks.antigravity
  }
  if (agent !== 'codex' && agent !== 'claude') {
    return ''
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 3}" height="${size * 3}" viewBox="0 0 24 24">${agentMarks[agent]}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
export function AgentMark(props: {
  agent?: string | null
  size?: number
  fallback?: Glyph
  color?: string
}) {
  const size = () => props.size ?? 14
  const agent = () => props.agent ?? undefined
  return (
    <If
      when={agentImage(agent(), size())}
      else={<Icon name={props.fallback ?? 'Sparkles'} size={size()} ink="foreground" />}
    >
      {(url) => (
        <Image
          src={url()}
          style={{
            width: size(),
            height: size(),
            flexShrink: 0,
            tintColor:
              agent() === 'antigravity'
                ? undefined
                : agent() === 'claude'
                  ? '#d97757'
                  : (props.color ?? token('foreground'))
          }}
        />
      )}
    </If>
  )
}
