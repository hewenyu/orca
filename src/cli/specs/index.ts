import type { CommandSpec } from '../discovery/command-spec'
import { AUTOMATION_COMMAND_SPECS } from './automations'
import { CORE_COMMAND_SPECS } from './core'
import { CHAT_COMMAND_SPECS } from './chat'
import { FILE_COMMAND_SPECS } from './file'
import { PROJECT_COMMAND_SPECS } from './project'
import { COMPUTER_COMMAND_SPECS } from './computer'
import { AGENT_HOOK_COMMAND_SPECS } from './agent-hooks'
import { AGENT_LAUNCH_COMMAND_SPECS } from './agent-launch'
import { AGENT_CONVERSATION_COMMAND_SPECS } from './agent-conversations'
import { DIAGNOSTICS_COMMAND_SPECS } from './diagnostics'
import { TERMINAL_DAEMON_COMMAND_SPECS } from './terminal-daemon'
import { EMULATOR_COMMAND_SPECS } from './emulator'
import { INTROSPECTION_COMMAND_SPECS } from './introspection'
import { SKILL_COMMAND_SPECS } from './skills'
import { SEARCH_COMMAND_SPECS } from './search'
import { PROFILE_STATE_COMMAND_SPECS } from './profile-state'
import { REFERENCE_COMMAND_SPECS } from './reference'
import { PORTS_COMMAND_SPECS } from './ports'
import { PLUGIN_AUTHORING_COMMAND_SPECS, PLUGIN_RUNTIME_COMMAND_SPECS } from './plugin'
import { PLUGIN_VIEW_COMMAND_SPECS } from './plugin-view'
import { PLUGIN_INSTALL_COMMAND_SPECS } from './plugin-install'
import { WORKSPACE_CLEANUP_COMMAND_SPECS } from './workspace-cleanup'
import { WINDOW_COMMAND_SPECS } from './window'

export const COMMAND_SPECS: CommandSpec[] = [
  ...CORE_COMMAND_SPECS,
  ...REFERENCE_COMMAND_SPECS,
  ...PROJECT_COMMAND_SPECS,
  ...FILE_COMMAND_SPECS,
  ...AUTOMATION_COMMAND_SPECS,
  ...WORKSPACE_CLEANUP_COMMAND_SPECS,
  ...COMPUTER_COMMAND_SPECS,
  ...AGENT_HOOK_COMMAND_SPECS,
  ...AGENT_LAUNCH_COMMAND_SPECS,
  ...AGENT_CONVERSATION_COMMAND_SPECS,
  ...CHAT_COMMAND_SPECS,
  ...DIAGNOSTICS_COMMAND_SPECS,
  ...TERMINAL_DAEMON_COMMAND_SPECS,
  ...INTROSPECTION_COMMAND_SPECS,
  ...EMULATOR_COMMAND_SPECS,
  ...SKILL_COMMAND_SPECS,
  ...SEARCH_COMMAND_SPECS,
  ...PROFILE_STATE_COMMAND_SPECS,
  ...PORTS_COMMAND_SPECS,
  ...PLUGIN_AUTHORING_COMMAND_SPECS,
  ...PLUGIN_RUNTIME_COMMAND_SPECS,
  ...PLUGIN_VIEW_COMMAND_SPECS,
  ...PLUGIN_INSTALL_COMMAND_SPECS,
  ...WINDOW_COMMAND_SPECS
]
