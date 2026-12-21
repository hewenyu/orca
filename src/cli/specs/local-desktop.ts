import { isLocalAgent } from '../../shared/agent-launch/catalog/local-agents'
import { RuntimeClientError } from '../runtime/connection/types'
import { isLocalEnvironmentSelector } from '../hosts/local-environment-selector'
import { COMMAND_SPECS } from './index'
import { BROWSER_ADVANCED_COMMAND_SPECS } from './browser-advanced'
import { BROWSER_BASIC_COMMAND_SPECS } from './browser-basic'
import { BROWSER_MOUSE_COMMAND_SPECS } from './browser-mouse'
import { BROWSER_TAB_PROFILE_COMMAND_SPECS } from './browser-tab-profile'

const browser = new Set([
  ...BROWSER_BASIC_COMMAND_SPECS,
  ...BROWSER_ADVANCED_COMMAND_SPECS,
  ...BROWSER_TAB_PROFILE_COMMAND_SPECS,
  ...BROWSER_MOUSE_COMMAND_SPECS
])
const excluded = new Set([
  'orchestration',
  'pair',
  'serve',
  'environment',
  'host',
  'claude-teams',
  'vm'
])

const remoteFlags = new Set(['pairing-code', 'environment', 'parent-environment'])

function localHelp(line: string): boolean {
  if (
    /\b(?:MCP|OpenCode|Copilot|Gemini|OMP|Grok|orca account|Claude Agent Teams)\b|--agent (?:pi|cursor|dsh)\b/i.test(
      line
    )
  ) {
    return false
  }
  return !/\b(?:paired (?:hosts?|computers?|servers?|Orca)|saved Orca server|runtime:<|ssh:<|orca (?:bot tools|browser|serve|environment|host|pair|agent send|claude-teams|orchestration)\b|orchestration\b|ORCA_ENVIRONMENT)|--(?:parent-environment|environment|pairing-code)\b/i.test(
    line
  )
}

export const LOCAL_COMMAND_SPECS = COMMAND_SPECS.filter(
  (spec) =>
    !browser.has(spec) &&
    !(spec.path[0] === 'bot' && spec.path[1] === 'tools') &&
    !spec.path.includes('mcp') &&
    !excluded.has(spec.path[0]) &&
    spec.path.join(' ') !== 'agent send'
).map((spec) => {
  const createBot = spec.path.join(' ') === 'bot create'
  return {
    ...spec,
    usage: spec.usage
      .replace(' [--parent-environment <environment>]', '')
      .replace(' [--environment <name>]', '')
      .replace(' [--on <saved Orca server>]', '')
      .replace('--host <host>', '--host local'),
    allowedFlags: spec.allowedFlags.filter(
      (flag) => !remoteFlags.has(flag) && !(flag === 'on' && createBot)
    ),
    notes: spec.notes?.filter(localHelp),
    examples: spec.examples?.filter(localHelp)
  }
})

// Only the director's control reply can dispatch. Normal project and skill commands still work.
const participantDispatchers = new Set([
  'bot',
  'chat',
  'agent-context',
  'terminal',
  'terminal-daemon',
  'automations'
])

function participantDispatch(path: string[]): boolean {
  if (path[0] === 'agent') {
    return path[1] !== 'installed' && path[1] !== 'models' && path[1] !== 'hooks'
  }
  return participantDispatchers.has(path[0]) || (path[0] === 'worktree' && path[1] === 'create')
}

export function assertLocalCommand(
  path: string[],
  flags: ReadonlyMap<string, string | boolean>
): void {
  const agent = flags.get('agent')
  if (typeof agent === 'string' && path[0] !== 'search') {
    if (agent === 'bot' && path[0] !== 'automations') {
      throw new RuntimeClientError('invalid_argument', 'Only automations can use --agent bot.')
    }
    const ids = path[0] === 'skills' ? agent.split(',').map((id) => id.trim()) : [agent]
    if (ids.some((id) => !isLocalAgent(id) && !(path[0] === 'automations' && id === 'bot'))) {
      throw new RuntimeClientError('invalid_argument', 'Choose claude, codex or antigravity (agy).')
    }
  }
  const env = process.env
  const inherited = env.ORCA_ENVIRONMENT?.trim()
  const pairing = (env.ORCA_PAIRING_CODE ?? env.ORCA_REMOTE_PAIRING)?.trim()
  if (
    pairing ||
    (inherited && !isLocalEnvironmentSelector(inherited)) ||
    flags.has('pairing-code') ||
    (flags.has('host') && !isLocalEnvironmentSelector(flags.get('host'))) ||
    (flags.has('environment') && !isLocalEnvironmentSelector(flags.get('environment'))) ||
    (flags.has('parent-environment') &&
      !isLocalEnvironmentSelector(flags.get('parent-environment')))
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      'This build only connects to the local desktop.'
    )
  }
  if (process.env.ORCA_DIRECTOR_PARTICIPANT === '1' && participantDispatch(path)) {
    throw new RuntimeClientError('invalid_argument', 'Return the result directly to the director.')
  }
}
