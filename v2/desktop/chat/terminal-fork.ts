import { platform } from 'nsh'
import {
  agentForksConversations,
  getAgentForkArgv
} from '../../../src/shared/agent-launch/startup/agent-resume-argv'
import { AiVaultChatForkSourceSchema } from '../../../src/shared/ai-vault/contracts/ai-vault-chat-fork-contract'
import { quotePosixShellUnlessPlain } from '../../../src/shared/shell/launch/shell-argument-quoting'
import { tr } from '../i18n/language'
import { record } from '../shell/records'
import { launchLocalTerminal, localCommand } from '../workspaces/agents'
import type { Chat } from './session'

export function offersTerminalFork(chat: Chat) {
  return (
    platform.os === 'linux' &&
    agentForksConversations(chat.agent) &&
    chat.app.prefs.device.flag('chatContinue') &&
    !!chat.workspace &&
    chat.rows.contents().conversation.length > 0
  )
}

export function startTerminalFork(chat: Chat) {
  const { app, workspace, group, sessionId, agent } = chat
  const { epoch, cursor } = chat.state()
  const current = () =>
    chat.ready() &&
    !chat.working() &&
    !chat.sending() &&
    app.workspace() === workspace &&
    app.dock.tab(group)?.entityId === sessionId &&
    chat.state().epoch === epoch &&
    chat.state().cursor?.sequence === cursor?.sequence
  const error = () => new Error(tr('The conversation changed. Please try again.'))
  app.open({
    kind: 'confirm',
    title: tr('Continue in terminal'),
    description: tr(
      'Open a separate copy in {{agent}} CLI? Drafts and queued messages stay in this chat.',
      { agent: chat.name }
    ),
    danger: false,
    action: tr('Continue'),
    run: async () => {
      if (!workspace || !current() || !offersTerminalFork(chat)) {
        throw error()
      }
      const shell = () => {
        const profile = app.settings.value('desktopShell')
        return record(profile) ? profile.path || profile.system : null
      }
      const path = shell()
      if (typeof path !== 'string' || !/(^|\/)(sh|bash|zsh|dash|ksh|ash|fish)$/u.test(path)) {
        throw new Error(tr('Choose a compatible Unix shell in Terminal settings.'))
      }
      const executable = await localCommand(app, agent)
      const reply = await app.client.call(
        'aiVault.prepareSessionResume',
        {
          sourceChat: { sessionId, workspaceId: workspace },
          executionHostId: 'local',
          fork: true
        },
        90000
      )
      const source = AiVaultChatForkSourceSchema.safeParse(
        record(reply) ? reply.cliForkSource : undefined
      ).data
      if (
        !source ||
        source.sourceAgent !== agent ||
        source.agent !== agent ||
        source.executionHostPlatform !== 'linux' ||
        !source.cwd?.startsWith('/') ||
        source.sessionId.startsWith('-') ||
        !record(reply) ||
        reply.forkedSession !== undefined
      ) {
        throw new Error(tr('This chat has no saved conversation to copy.'))
      }
      const args = getAgentForkArgv(agent, { key: 'session_id', id: source.sessionId })
      if (!args || args[0] !== agent) {
        throw new Error(tr('Could not prepare the local session.'))
      }
      const line = [executable, ...args.slice(1).map(quotePosixShellUnlessPlain)].join(' ')
      if (!current() || shell() !== path) {
        throw error()
      }
      await launchLocalTerminal(app, workspace, group, line, {
        agent,
        cwd: source.cwd,
        codexHome: source.codexHome
      })
    }
  })
}
