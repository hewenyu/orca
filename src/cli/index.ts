#!/usr/bin/env node
import './runtime/app-launch/packaged-cli-interpreter'
import {
  mcpManagementDisabledMessage,
  PERSONAL_PHASE1_SURFACES
} from '../shared/personal/phase1-surface-policy'

// The SSH bridge runs here, but ORCA_CLI_CWD carries the remote caller's directory.
function resolveInvocationCwd(): string {
  const override = process.env.ORCA_CLI_CWD
  return typeof override === 'string' && override.length > 0 ? override : process.cwd()
}

export async function main(
  argv = process.argv.slice(2),
  cwd = resolveInvocationCwd(),
  configureExecutable?: (commandPath: readonly string[]) => void
): Promise<void> {
  if (argv[0] === 'mcp' && argv[1] === 'stdio-bridge') {
    if (!PERSONAL_PHASE1_SURFACES.mcpManagement) {
      process.stderr.write(`${mcpManagementDisabledMessage()}\n`)
      process.exitCode = 1
      return
    }
    const { runMcpStdioBridge } = await import('./mcp/mcp-stdio-bridge.js')
    await runMcpStdioBridge(argv.slice(2), cwd)
    return
  }
  const { runCliMain } = await import('./cli-main.js')
  await runCliMain(argv, cwd, configureExecutable)
}

if (require.main === module) {
  const argv = process.argv.slice(2)
  const cwd = resolveInvocationCwd()
  if (argv[0] === 'mcp' && argv[1] === 'stdio-bridge') {
    void main(argv, cwd)
  } else {
    void import('./cli-main.js').then(({ runCliExecutable }) => runCliExecutable(argv, cwd))
  }
}
