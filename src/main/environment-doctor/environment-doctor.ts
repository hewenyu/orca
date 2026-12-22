import { join } from 'node:path'
import type {
  EnvironmentDoctorCheck,
  EnvironmentDoctorResult
} from '../../shared/workspace-setup/environment-doctor/environment-doctor-types'
import { tuiAgentDisplayName } from '../../shared/agent-launch/catalog/tui-agent-display-names'
import { inferRepoToolRequirements } from './repo-tool-requirements'
import {
  check,
  type EnvironmentDoctorDeps,
  type EnvironmentDoctorOptions
} from './environment-doctor-check'
import { checkGit, probeGitCheckout, type GitCheckoutProbe } from './environment-doctor-git'
import { checkSetup } from './environment-doctor-setup'

export type {
  EnvironmentDoctorCommandResult,
  EnvironmentDoctorDeps,
  EnvironmentDoctorOptions
} from './environment-doctor-check'

const GIB = 1024 ** 3
const DISK_FAIL_BYTES = 1 * GIB
const DISK_WARN_BYTES = 5 * GIB

export async function runEnvironmentDoctor(
  options: EnvironmentDoctorOptions,
  deps: EnvironmentDoctorDeps
): Promise<EnvironmentDoctorResult> {
  if (!(await deps.isDirectory(options.worktreePath))) {
    return buildResult(options.worktreePath, [
      check(
        'workspace',
        'workspace.path',
        'fail',
        `Path is not a directory: ${options.worktreePath}`,
        { remediation: 'Run the doctor from the workspace checkout, or pass --path.' }
      )
    ])
  }
  await deps.prepare()
  const hasGit = (await deps.findCommands(['git'])).has('git')
  const checkout: GitCheckoutProbe = hasGit
    ? await probeGitCheckout(options.worktreePath, deps)
    : { kind: 'not-checkout' }
  const root = checkout.kind === 'checkout' ? checkout.root : options.worktreePath
  const readRepoFile = (relativePath: string): Promise<string | null> =>
    deps.readFile(join(root, relativePath))
  const repoFileExists = (relativePath: string): Promise<boolean> =>
    deps.exists(join(root, relativePath))

  const requirements = await inferRepoToolRequirements(readRepoFile, repoFileExists, deps.platform)
  const found = await deps.findCommands(requirements.map((entry) => entry.command))
  const toolChecks: EnvironmentDoctorCheck[] = [
    hasGit
      ? check('tools', 'tool.git', 'pass', 'git is installed.')
      : check('tools', 'tool.git', 'fail', 'git is not on PATH.', {
          remediation: 'Install git in the environment image.'
        }),
    ...requirements.map((requirement) =>
      found.has(requirement.command)
        ? check(
            'tools',
            `tool.${requirement.command}`,
            'pass',
            `${requirement.command} is installed (needed by ${requirement.reason}).`
          )
        : check(
            'tools',
            `tool.${requirement.command}`,
            'fail',
            `${requirement.command} is not on PATH, but ${requirement.reason} needs it.`,
            {
              remediation: `Install ${requirement.command} in the environment image or setup script.`
            }
          )
    )
  ]

  const [agentChecks, gitChecks, diskChecks] = await Promise.all([
    checkAgents(deps),
    hasGit ? checkGit(checkout, deps) : Promise.resolve([]),
    checkDisk(root, deps)
  ])
  const setupChecks = await checkSetup(deps, {
    root,
    runSetup: options.runSetup === true,
    checkout,
    impliesInstall: requirements.length > 0,
    readRepoFile
  })

  return buildResult(root, [
    ...toolChecks,
    ...agentChecks,
    ...gitChecks,
    ...setupChecks,
    ...diskChecks
  ])
}

async function checkAgents(deps: EnvironmentDoctorDeps): Promise<EnvironmentDoctorCheck[]> {
  const agents = await deps.detectAgents().catch((): string[] => [])
  if (agents.length === 0) {
    return [
      check('agents', 'agent.cli', 'warn', 'No coding-agent CLI was found on PATH.', {
        remediation: 'Install the agent you run here (for example claude or codex).'
      })
    ]
  }
  return agents.map((agent) =>
    check(
      'agents',
      `agent.${agent}`,
      'pass',
      `${tuiAgentDisplayName(agent) ?? agent} is installed.`
    )
  )
}

async function checkDisk(
  worktreePath: string,
  deps: EnvironmentDoctorDeps
): Promise<EnvironmentDoctorCheck[]> {
  const free = await deps.freeBytes(worktreePath).catch(() => null)
  if (free === null) {
    return [check('disk', 'disk.free', 'warn', 'Could not read free disk space.')]
  }
  const label = `${(free / GIB).toFixed(1)} GB free`
  if (free < DISK_FAIL_BYTES) {
    return [
      check('disk', 'disk.free', 'fail', `Only ${label}.`, {
        remediation: 'Grow the disk or clean caches; installs and builds will fail.'
      })
    ]
  }
  if (free < DISK_WARN_BYTES) {
    return [
      check('disk', 'disk.free', 'warn', `Only ${label}.`, {
        remediation: 'Consider a larger disk; dependency installs can need several GB.'
      })
    ]
  }
  return [check('disk', 'disk.free', 'pass', `${label}.`)]
}

function buildResult(
  worktreePath: string,
  checks: EnvironmentDoctorCheck[]
): EnvironmentDoctorResult {
  return { worktreePath, ok: checks.every((entry) => entry.status !== 'fail'), checks }
}
