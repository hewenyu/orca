import { realHomeCodexResumeEnvDeletion } from '../../../src/shared/ai-vault/resume/ai-vault-resume-command'
import { tr } from '../i18n/language'
import { quotePosixShellUnlessPlain } from '../../../src/shared/shell/launch/shell-argument-quoting'
import {
  isSupportedPersonalTuiAgent,
  type PersonalSupportedTuiAgent
} from '../../../src/shared/personal/phase1-surface-policy'
import { record } from '../shell/catalog'
import type { Desktop } from '../shell/desktop'

export type Agent = PersonalSupportedTuiAgent
export const agentNames = {
  terminal: 'Terminal',
  codex: 'Codex',
  claude: 'Claude',
  antigravity: 'Antigravity'
}
export async function installedAgents(app: Desktop, id?: string): Promise<Agent[]> {
  const result = await app.client.call(
    'preflight.detectAgents',
    id ? { project: { repo: `id:${id}` } } : {}
  )
  const agents = record(result) ? result.agents : result
  return Array.isArray(agents) ? agents.filter(isSupportedPersonalTuiAgent) : []
}

export async function localCommand(app: Desktop, agent: Agent) {
  const reply = await app.client.call('cli.localAgentPaths')
  const entry = record(reply) ? reply[agent] : null
  if (
    !record(entry) ||
    entry.state !== 'found' ||
    typeof entry.executablePath !== 'string' ||
    !entry.executablePath.startsWith('/') ||
    /[\p{Cc}]/u.test(entry.executablePath)
  ) {
    throw new Error(
      tr('Install {{agent}} locally and refresh the available agents.', {
        agent: agentNames[agent]
      })
    )
  }
  return quotePosixShellUnlessPlain(entry.executablePath)
}

export async function launchLocalTerminal(
  app: Desktop,
  workspace: string | undefined,
  groupId: string | undefined,
  line: string,
  resume?: { agent: Agent; cwd: string | null; codexHome: string | null }
) {
  if (
    !groupId ||
    !workspace ||
    app.workspace() !== workspace ||
    !app.dock.layoutFor(workspace)?.groups.some((g) => g.id === groupId)
  ) {
    throw new Error(tr('Return to the original workspace to continue.'))
  }
  if ([line, resume?.cwd, resume?.codexHome].some((part) => part && /[\p{Cc}]/u.test(part))) {
    throw new Error(tr('The resume command contains control characters.'))
  }
  const tabId = crypto.randomUUID()
  const leafId = crypto.randomUUID()
  const reply = await app.client.call(
    'terminal.create',
    {
      worktree: `id:${workspace}`,
      tabId,
      leafId,
      command: line,
      ...(resume?.cwd ? { cwd: resume.cwd } : {}),
      ...(resume?.agent === 'codex' && resume.codexHome
        ? { env: { CODEX_HOME: resume.codexHome } }
        : {}),
      ...(resume ? realHomeCodexResumeEnvDeletion(resume) : {}),
      startupCommandDelivery: 'shell-ready',
      windowTab: true,
      windowTabCreate: { type: 'createTerminalTab', workspace, groupId, tabId, leafId }
    },
    60000
  )
  if (!record(reply) || !record(reply.terminal)) {
    throw new Error(tr('Could not start the terminal.'))
  }
  if (app.workspace() === workspace) {
    app.dock.focus(groupId, tabId, workspace, leafId)
  }
}
