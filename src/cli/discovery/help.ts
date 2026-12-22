import { withInvokedCliCommand } from '../orchestration/recovery/runtime-compatibility'
import type { CommandSpec } from './command-spec'
import {
  findCommandSpec,
  isCommandGroup,
  matches,
  supportsBrowserPageFlag
} from '../arguments/args'
import { unknownCommandData } from './command-suggestion'
import { formatCommandScopedFlagHelp } from './command-scoped-flag-help'
import { FLAG_HELP_TEXT } from './flag-help-text'

function rootHelp(specs: CommandSpec[]): string {
  const commands = new Set(specs.filter((spec) => !spec.hidden).map((spec) => spec.path[0]))
  return [
    'Yueban IDE · Local desktop',
    '',
    'Usage: orca <command> [options]',
    '',
    'Commands:',
    ...Array.from(commands)
      .sort()
      .map((command) => `  ${command}`),
    '',
    'Run `orca <command> --help` for usage.'
  ].join('\n')
}

export function printHelp(specs: CommandSpec[], commandPath: string[] = []): void {
  console.log(formatHelp(specs, commandPath))
}

function formatHelp(specs: CommandSpec[], commandPath: string[]): string {
  const exactSpec = findCommandSpec(specs, commandPath)
  if (exactSpec) {
    return withInvokedCliCommand(formatCommandHelp(exactSpec))
  }

  if (isCommandGroup(specs, commandPath)) {
    return withInvokedCliCommand(formatGroupHelp(specs, commandPath))
  }

  if (commandPath.length > 0) {
    const { nextSteps } = unknownCommandData(specs, commandPath)
    const recovery = nextSteps.map((step) => `Next step: ${withInvokedCliCommand(step)}`).join('\n')
    return `Unknown command: ${commandPath.join(' ')}${recovery ? `\n${recovery}` : ''}\n\n${withInvokedCliCommand(rootHelp(specs))}`
  }

  return withInvokedCliCommand(rootHelp(specs))
}

export function formatCommandHelp(spec: CommandSpec): string {
  const lines = [`orca ${spec.path.join(' ')}`, '', `Usage: ${spec.usage}`, '', spec.summary]
  const displayedFlags =
    spec.argumentMode === 'passthrough'
      ? []
      : supportsBrowserPageFlag(spec)
        ? [...spec.allowedFlags, 'page']
        : spec.allowedFlags

  if (displayedFlags.length > 0) {
    lines.push('', 'Options:')
    for (const flag of displayedFlags) {
      const help =
        flag === 'host' && spec.usage.includes('--host local')
          ? '--host local           Use this computer'
          : formatCommandFlagHelp(flag, spec.path)
      lines.push(`  ${help}`)
    }
  }

  if (spec.notes && spec.notes.length > 0) {
    lines.push('', 'Notes:')
    for (const note of spec.notes) {
      lines.push(`  ${note}`)
    }
  }

  if (spec.examples && spec.examples.length > 0) {
    lines.push('', 'Examples:')
    for (const example of spec.examples) {
      lines.push(`  $ ${example}`)
    }
  }

  return lines.join('\n')
}

export function formatGroupHelp(specs: CommandSpec[], groupPath: string[]): string {
  const group = groupPath.join(' ')
  const lines = [`orca ${group}`, '', `Usage: orca ${group} <command> [options]`, '', 'Commands:']
  const members = specs.filter(
    (spec) =>
      spec.path.length > groupPath.length &&
      matches(spec.path.slice(0, groupPath.length), groupPath)
  )
  const visible = members.filter((spec) => spec.hidden !== true)
  // A group of only hidden commands was typed by name, so it lists them.
  for (const spec of visible.length > 0 ? visible : members) {
    lines.push(`  ${spec.path.slice(groupPath.length).join(' ').padEnd(18)} ${spec.summary}`)
  }
  lines.push('', `Run \`orca ${group} <command> --help\` for command-specific usage.`)
  return lines.join('\n')
}

function formatCommandFlagHelp(flag: string, commandPath: string[]): string {
  const command = commandPath.join(' ')
  const scopedHelp = formatCommandScopedFlagHelp(command, flag)
  if (scopedHelp) {
    return scopedHelp
  }
  if (command === 'terminal close' && flag === 'tab') {
    return '--tab                  Close the whole tab and wait for durable persistence'
  }
  if (command === 'terminal set-pane-title' && flag === 'title') {
    return '--title <text>         Custom title for one pane (pass "" to reset)'
  }
  if (command === 'skills get' && flag === 'full') {
    return '--full                 Print the full guide with bundled references'
  }
  if (command === 'worktree create' && flag === 'parent-worktree') {
    return '--parent-worktree <selector> Parent selector such as identity:<identity>, active/current, id:<repo-id>::<path>, branch:<branch>, issue:<number>, path:<path>, folder:<id>, or worktree:<worktreeId>'
  }
  if (flag === 'agent' && command.startsWith('agent ')) {
    return '--agent <id>           Local CLI: claude, codex, or antigravity (agy)'
  }
  if (command === 'chat rename' && flag === 'session') {
    return '--session <id>        Chat session id (defaults to the chat this runs in)'
  }
  if (command === 'chat rename' && flag === 'name') {
    return '--name <text>         New name for the chat'
  }
  if (flag === 'key' && command === 'computer hotkey') {
    return '--key <key-combo>      Modifier chord with one key, e.g. CmdOrCtrl+A; a punctuation key is its unshifted character (CmdOrCtrl+, or CmdOrCtrl+Shift+/)'
  }
  if (flag === 'key' && command === 'computer press-key') {
    return '--key <key>            Single key: Return, Escape, Tab, Space, Backspace, Delete, Insert, Home, End, PageUp, PageDown, Left, Right, Up, Down, or one letter, digit or unshifted punctuation character'
  }
  return formatFlagHelp(flag)
}

export function formatFlagHelp(flag: string): string {
  return FLAG_HELP_TEXT[flag] ?? `--${flag}`
}
