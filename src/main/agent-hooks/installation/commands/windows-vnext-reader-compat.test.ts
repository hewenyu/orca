import { describe, expect, it } from 'vitest'
import {
  applyManagedHooks,
  applyManagedStatusLine,
  getStatusLineSlotState,
  removeManagedHooks,
  removeManagedStatusLine
} from '../../../claude/hooks/hook-settings'
import { getClaudeManagedHookPlan } from '../../../claude/hooks/claude-managed-hook-events'
import {
  bundleHasStaleManagedCommand,
  createAntigravityManagedCommandMatcher,
  removeInstalledConfig
} from '../../../antigravity/hooks-json-bundle'
import { WINDOWS_POWERSHELL_HOOK_ENVIRONMENT_GUARD } from '../scripts/hook-stdin-contract'
import { createManagedCommandMatcher, removeManagedCommands } from './managed-hook-command-matching'
import { buildWindowsGuardedCmdHookCommand } from './windows-guarded-cmd-hook-command'
import {
  buildWindowsNativeHookGuard,
  parseWindowsNativeHookGuard
} from './windows-native-hook-guard-command'
import { wrapRuntimeHomeHookCommand } from './runtime-home-hook-command'
import { wrapWindowsPowerShellEncodedCommand } from './windows-powershell-hook-launcher'

const PS_EXE = 'C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'
const PANE_CMD = 'if not defined ORCA_PANE_KEY if not defined ORCA_AGENT_PANE'

const encodePs = (script: string, prefix = ''): string =>
  `${prefix}${PS_EXE} -NoProfile -EncodedCommand ${Buffer.from(`$ProgressPreference='SilentlyContinue'; ${script}`, 'utf16le').toString('base64')}`

const psPane = (fallback?: string): string =>
  `if (-not ($env:ORCA_PANE_KEY -or $env:ORCA_AGENT_PANE)) { ${fallback ? `Write-Output '${fallback}'; ` : ''}exit 0 }; `

const psBody = (
  target: string,
  opts: { arg?: string; env?: string; fallback?: string; drain?: boolean } = {}
): string =>
  `${psPane(opts.fallback)}try { Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force -ErrorAction SilentlyContinue } catch {}; ${opts.env ?? ''}if (Test-Path -LiteralPath '${target}' -PathType Leaf) { & '${target}'${opts.arg ? ` '${opts.arg}'` : ''}; exit $LASTEXITCODE }; ${opts.fallback ? `Write-Output '${opts.fallback}'; ` : ''}${opts.drain ? `${WINDOWS_POWERSHELL_HOOK_ENVIRONMENT_GUARD}; [Console]::In.ReadToEnd() | Out-Null; ` : ''}exit 0`

describe('v-next Windows pane-guarded hook command reader compatibility', () => {
  it('recognizes, replaces without duplicating, and removes every v-next Windows form across all agents', () => {
    const devHooks = 'C:\\Users\\dev\\.orca\\agent-hooks'
    const spHooks = 'C:\\Users\\Alice Smith\\.orca\\agent-hooks'
    const uniHooks = 'C:\\Users\\李\\.orca\\agent-hooks'
    const pctHooks = 'C:\\Users\\B %B\\.orca\\agent-hooks'
    const userHook = { type: 'command' as const, command: 'echo user-hook', timeout: 10 }

    // 1. Guarded cmd forms (unquoted caret, quoted, shell-neutral, argv, cmd-inline) + #65488 caret.
    const cmdCases: [string, string][] = [
      [
        'antigravity-pre-tool-use.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c (${PANE_CMD} exit 0) ^& if exist ${devHooks}\\antigravity-pre-tool-use.cmd (call ${devHooks}\\antigravity-pre-tool-use.cmd 2^>nul ^|^| exit /b 0)`
      ],
      [
        'antigravity-stop.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c (${PANE_CMD} (echo {}^& exit 0)) ^& if exist ${devHooks}\\antigravity-stop.cmd (call ${devHooks}\\antigravity-stop.cmd 2^>nul ^|^| exit /b 0) else (echo {})`
      ],
      [
        'antigravity-stop.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c if exist ${devHooks}\\antigravity-stop.cmd (call ${devHooks}\\antigravity-stop.cmd 2^>nul ^|^| exit /b 0) else (echo {})`
      ],
      [
        'antigravity-tui-state.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\antigravity-tui-state.cmd (call ${devHooks}\\antigravity-tui-state.cmd 2>nul || exit /b 0)"`
      ],
      [
        'gemini-hook.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} (echo {}& exit 0)) & if exist ${devHooks}\\gemini-hook.cmd (call ${devHooks}\\gemini-hook.cmd 2>nul || exit /b 0) else (echo {})"`
      ],
      [
        'grok-hook.cmd',
        `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\grok-hook.cmd (call ${devHooks}\\grok-hook.cmd 2>nul || exit /b 0)"`
      ],
      [
        'codebuddy-hook.cmd',
        `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} (echo {}& exit 0)) & if exist ${devHooks}\\codebuddy-hook.cmd (call ${devHooks}\\codebuddy-hook.cmd 2>nul || exit /b 0) else (echo {})"`
      ],
      [
        'claude-hook.cmd',
        `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} (echo {}& exit 0)) & if exist ${devHooks}\\orca-agent-hook.exe (call ${devHooks}\\orca-agent-hook.exe claude 2>nul || exit /b 0) else (echo {})"`
      ],
      [
        'claude-hook.cmd',
        `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} (echo {}& exit 0)) & if exist ${devHooks}\\claude-hook.cmd (call ${devHooks}\\claude-hook.cmd 2>nul || exit /b 0) else (echo {})"`
      ],
      [
        'claude-statusline.cmd',
        `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\claude-statusline.cmd (call ${devHooks}\\claude-statusline.cmd 2>nul || exit /b 0)"`
      ],
      [
        'jcode-hook.cmd',
        `'C:\\Windows\\System32\\cmd.exe' /d /v:off /c (${PANE_CMD} exit 0) & if exist '${spHooks}\\jcode-hook.cmd' (call '${spHooks}\\jcode-hook.cmd' 2>nul || exit /b 0)`
      ],
      [
        'jcode-hook.cmd',
        `'C:\\Windows\\System32\\cmd.exe' /d /v:off /c (${PANE_CMD} exit 0) & if exist '${uniHooks}\\jcode-hook.cmd' (call '${uniHooks}\\jcode-hook.cmd' 2>nul || exit /b 0)`
      ],
      [
        'cursor-before-submit-prompt-hook.cmd',
        `(${PANE_CMD} (echo {"continue":true}& exit 0)) & if exist ${devHooks}\\cursor-before-submit-prompt-hook.cmd (call ${devHooks}\\cursor-before-submit-prompt-hook.cmd 2>nul || exit /b 0) else (echo {"continue":true})`
      ],
      [
        'cursor-hook.cmd',
        `(${PANE_CMD} (echo {}& exit 0)) & if exist ${devHooks}\\cursor-hook.cmd (call ${devHooks}\\cursor-hook.cmd 2>nul || exit /b 0) else (echo {})`
      ],
      [
        'kiro-hook.cmd',
        `(${PANE_CMD} exit 0) & if exist ${devHooks}\\kiro-hook.cmd (call ${devHooks}\\kiro-hook.cmd 2>nul || exit /b 0)`
      ],
      [
        'kimi-hook.cmd',
        `(${PANE_CMD} exit 0) & if exist ${devHooks}\\kimi-hook.cmd (call ${devHooks}\\kimi-hook.cmd 2>nul || exit /b 0)`
      ],
      [
        'droid-hook.cmd',
        `(${PANE_CMD} exit 0) & if exist ${devHooks}\\droid-hook.cmd (call ${devHooks}\\droid-hook.cmd 2>nul || exit /b 0)`
      ],
      [
        'command-code-hook.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\command-code-hook.cmd (call ${devHooks}\\command-code-hook.cmd 2>nul || exit /b 0)"`
      ],
      [
        'devin-hook.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\devin-hook.cmd (call ${devHooks}\\devin-hook.cmd 2>nul || exit /b 0)"`
      ],
      [
        'dsh-hook.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\dsh-hook.cmd (call ${devHooks}\\dsh-hook.cmd 2>nul || exit /b 0)"`
      ],
      [
        'muse-hook.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\muse-hook.cmd (call ${devHooks}\\muse-hook.cmd 2>nul || exit /b 0)"`
      ],
      [
        'zcode-hook.cmd',
        `C:\\Windows\\System32\\cmd.exe /d /v:off /c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\zcode-hook.cmd (call ${devHooks}\\zcode-hook.cmd 2>nul || exit /b 0)"`
      ]
    ]
    for (const [script, cmd] of cmdCases) {
      const m = createManagedCommandMatcher(script)
      expect(m(cmd), script).toBe(true)
      expect(removeManagedCommands([{ command: cmd }, userHook], m), script).toEqual([userHook])
    }

    // 2. Encoded PowerShell forms (pane-guarded, inline-prefixed, and Claude B %B native exe).
    const cursorSpPrompt = encodePs(
      `${psPane('{"continue":true}')}try { Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force -ErrorAction SilentlyContinue } catch {}; [Console]::InputEncoding = New-Object System.Text.UTF8Encoding; $OutputEncoding = [Console]::InputEncoding; $env:ORCA_CURSOR_HOOK_RESPONSE = '{"continue":true}'; if (Test-Path -LiteralPath '${spHooks}\\cursor-hook.cmd' -PathType Leaf) { & '${spHooks}\\cursor-hook.cmd'; exit $LASTEXITCODE }; Write-Output '{"continue":true}'; exit 0`,
      `(${PANE_CMD} (echo {"continue":true}& exit 0)) & `
    )
    const cursorSpStop = encodePs(
      `${psPane('{}')}try { Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force -ErrorAction SilentlyContinue } catch {}; [Console]::InputEncoding = New-Object System.Text.UTF8Encoding; $OutputEncoding = [Console]::InputEncoding; $env:ORCA_CURSOR_HOOK_RESPONSE = '{}'; if (Test-Path -LiteralPath '${spHooks}\\cursor-hook.cmd' -PathType Leaf) { & '${spHooks}\\cursor-hook.cmd'; exit $LASTEXITCODE }; Write-Output '{}'; exit 0`,
      `(${PANE_CMD} (echo {}& exit 0)) & `
    )
    const psCases: [string, string][] = [
      ['cursor-hook.cmd', cursorSpPrompt],
      ['cursor-hook.cmd', cursorSpStop],
      ['kiro-hook.cmd', encodePs(psBody(`${spHooks}\\kiro-hook.cmd`), `(${PANE_CMD} exit 0) & `)],
      ['kimi-hook.cmd', encodePs(psBody(`${spHooks}\\kimi-hook.cmd`), `(${PANE_CMD} exit 0) & `)],
      ['droid-hook.cmd', encodePs(psBody(`${spHooks}\\droid-hook.cmd`), `(${PANE_CMD} exit 0) & `)],
      [
        'antigravity-stop.cmd',
        encodePs(psBody(`${spHooks}\\antigravity-stop.cmd`, { fallback: '{"decision":""}' }))
      ],
      ['gemini-hook.cmd', encodePs(psBody(`${spHooks}\\gemini-hook.cmd`, { fallback: '{}' }))],
      ['grok-hook.cmd', encodePs(psBody(`${spHooks}\\grok-hook.cmd`))],
      ['jcode-hook.cmd', encodePs(psBody(`${pctHooks}\\jcode-hook.cmd`))],
      [
        'claude-hook.cmd',
        encodePs(
          psBody(`${pctHooks}\\orca-agent-hook.exe`, { arg: 'claude', fallback: '{}', drain: true })
        )
      ]
    ]
    for (const [script, cmd] of psCases) {
      const m = createManagedCommandMatcher(script)
      expect(m(cmd), script).toBe(true)
      expect(removeManagedCommands([{ command: cmd }, userHook], m), script).toEqual([userHook])
    }

    // 3. Unencoded PowerShell for Qwen Code, Qoder, and Qoder CN.
    for (const script of ['qwen-code-hook.cmd', 'qoder-hook.cmd', 'qoder-cn-hook.cmd']) {
      const unencoded = `${psPane('{}')}$scriptPath = Join-Path $env:USERPROFILE '.orca\\agent-hooks\\${script}'; if (Test-Path -LiteralPath $scriptPath -PathType Leaf) { & $scriptPath; exit $LASTEXITCODE }; Write-Output '{}'; exit 0`
      const m = createManagedCommandMatcher(script)
      expect(m(unencoded), script).toBe(true)
      expect(
        removeManagedCommands(
          [{ hooks: [{ type: 'command', command: unencoded, shell: 'powershell' }, userHook] }],
          m
        ),
        script
      ).toEqual([{ hooks: [userHook] }])
    }

    // 4. Claude native-exe exec form (including drive-root / spaced / Unicode SystemRoot).
    const vNextNative = (sysRoot: string, exePath: string) => ({
      type: 'command' as const,
      command: `${sysRoot.replace(/\\$/, '')}\\System32\\cmd.exe`,
      args: [
        '/d',
        '/v:off',
        '/c',
        ...`(${PANE_CMD} (echo {}& exit 0)) & if exist`.split(' '),
        exePath,
        '(2>nul',
        exePath,
        'claude',
        ...'|| (echo {}& exit 0)) else (echo {}& exit 0)'.split(' ')
      ],
      timeout: 10
    })
    for (const sr of ['C:\\Windows', 'D:\\', 'D:\\Custom Windows', 'D:\\Fenêtres']) {
      const h = vNextNative(sr, `${spHooks}\\orca-agent-hook.exe`)
      expect(parseWindowsNativeHookGuard(h.command, h.args)).toEqual({
        exePath: `${spHooks}\\orca-agent-hook.exe`,
        agent: 'claude'
      })
    }

    // 5. Provider replace (no duplicates) & remove on v-next configs.
    const claudePlan = getClaudeManagedHookPlan('2.1.353')
    const mainClaudeHook = {
      type: 'command' as const,
      command: `${devHooks}\\claude-hook.cmd`,
      timeout: 10
    }
    const vNextClaudeCfg = {
      hooks: {
        Stop: [
          { hooks: [vNextNative('C:\\Windows', `${spHooks}\\orca-agent-hook.exe`), userHook] }
        ],
        UserPromptSubmit: [{ hooks: [{ type: 'command' as const, command: cmdCases[7][1] }] }]
      },
      statusLine: { type: 'command' as const, command: cmdCases[9][1] }
    }
    const replacedClaude = applyManagedHooks(
      vNextClaudeCfg,
      () => mainClaudeHook,
      'claude-hook.cmd',
      claudePlan,
      false
    )
    expect(replacedClaude.hooks?.Stop).toEqual([{ hooks: [userHook] }, { hooks: [mainClaudeHook] }])
    expect(replacedClaude.hooks?.UserPromptSubmit).toEqual([
      { hooks: [{ ...mainClaudeHook, async: true }] }
    ])
    expect(getStatusLineSlotState(vNextClaudeCfg, 'claude-statusline.cmd')).toBe('managed')
    expect(
      applyManagedStatusLine(
        vNextClaudeCfg,
        `${devHooks}\\claude-statusline.cmd`,
        'claude-statusline.cmd'
      ).statusLine
    ).toEqual({ type: 'command', command: `${devHooks}\\claude-statusline.cmd` })
    expect(
      removeManagedStatusLine(vNextClaudeCfg, 'claude-statusline.cmd').config.statusLine
    ).toBeUndefined()
    expect(removeManagedHooks(vNextClaudeCfg, 'claude-hook.cmd').config.hooks).toEqual({
      Stop: [{ hooks: [userHook] }]
    })

    // 6. Runtime-home v-next Windows pane guard (and main emitters remain unchanged).
    const mainRt = wrapRuntimeHomeHookCommand('claude-hook', { neutralJsonWhenMissing: true })
    const vNextRt = mainRt.replace(
      'msys*|cygwin*|win32*) if [ -f ',
      'msys*|cygwin*|win32*) if [ -n "${ORCA_PANE_KEY-}${ORCA_AGENT_PANE-}" ] && [ -f '
    )
    const vNextStatusRt = wrapRuntimeHomeHookCommand('claude-statusline')
      .replace(
        'msys*|cygwin*|win32*) if [ -f ',
        'msys*|cygwin*|win32*) if [ -n "${ORCA_PANE_KEY-}${ORCA_AGENT_PANE-}" ] && [ -f '
      )
      .replaceAll(
        'if [ -z "${ORCA_AGENT_HOOK_PORT-}" ] || [ -z "${ORCA_AGENT_HOOK_TOKEN-}" ]; then exit 0; fi; cat >/dev/null 2>&1 || :',
        ':'
      )
    expect(createManagedCommandMatcher('claude-hook.cmd')(vNextRt)).toBe(true)
    expect(createManagedCommandMatcher('claude-statusline.cmd')(vNextStatusRt)).toBe(true)
    expect(mainRt).not.toContain('msys*|cygwin*|win32*) if [ -n "${ORCA_PANE_KEY-}')
    expect(
      buildWindowsGuardedCmdHookCommand(`${devHooks}\\antigravity-stop.cmd`, {
        env: { SystemRoot: 'C:\\Windows' }
      })
    ).not.toContain('ORCA_PANE_KEY')
    // Drive-root SystemRoot (D:\ -> D:/System32/WindowsPowerShell/v1.0/powershell.exe) encoded fallbacks.
    const driveRootPs = encodePs(
      psBody(`${spHooks}\\claude-hook.cmd`, { fallback: '{}', drain: true })
    ).replace('C:/Windows/System32/', 'D:/System32/')
    const driveRootCfg = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command' as const, command: driveRootPs }, userHook] }]
      }
    }
    expect(createManagedCommandMatcher('claude-hook.cmd')(driveRootPs)).toBe(true)
    expect(
      applyManagedHooks(driveRootCfg, () => mainClaudeHook, 'claude-hook.cmd', claudePlan, false)
        .hooks?.Stop
    ).toEqual([{ hooks: [userHook] }, { hooks: [mainClaudeHook] }])

    expect(
      buildWindowsNativeHookGuard(`${devHooks}\\orca-agent-hook.exe`, 'claude', {
        SystemRoot: 'C:\\Windows'
      })?.args
    ).not.toContain('ORCA_PANE_KEY')
    expect(
      Buffer.from(
        wrapWindowsPowerShellEncodedCommand('exit 0').split('-EncodedCommand ')[1],
        'base64'
      ).toString('utf16le')
    ).not.toContain('ORCA_PANE_KEY')
  })

  it('preserves user-edited v-next lookalikes and stays linear on malformed inputs', () => {
    const devHooks = 'C:\\Users\\dev\\.orca\\agent-hooks'
    const spHooks = 'C:\\Users\\Alice Smith\\.orca\\agent-hooks'
    const mClaude = createManagedCommandMatcher('claude-hook.cmd')
    const mGrok = createManagedCommandMatcher('grok-hook.cmd')
    const mAgyStop = createManagedCommandMatcher('antigravity-stop.cmd')
    const mCopilot = createManagedCommandMatcher('copilot-hook.cmd')

    // Guarded Antigravity rejects injected ORCA_ANTIGRAVITY_EVENT; unguarded pwsh native exe stays user-owned.
    const agyEdited = encodePs(
      psBody(`${spHooks}\\antigravity-stop.cmd`, {
        env: "$env:ORCA_ANTIGRAVITY_EVENT = 'Mine'; ",
        fallback: '{"decision":""}'
      })
    )
    const unguardedPwshNative = encodePs(
      `try { Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force -ErrorAction SilentlyContinue } catch {}; if (Test-Path -LiteralPath '${spHooks}\\orca-agent-hook.exe' -PathType Leaf) { & '${spHooks}\\orca-agent-hook.exe' 'claude'; exit $LASTEXITCODE }; Write-Output '{}'; exit 0`
    ).replace(PS_EXE, 'C:/Tools/pwsh.exe')
    const envBeforePanePayload = `$env:ORCA_COPILOT_HOOK_EVENT = 'Stop'; ${psPane('{}')}if (Test-Path -LiteralPath '${spHooks}\\copilot-hook.cmd' -PathType Leaf) { & '${spHooks}\\copilot-hook.cmd' 'Stop'; exit $LASTEXITCODE }; Write-Output '{}'; exit 0`
    expect(mAgyStop(agyEdited)).toBe(false)
    expect(mClaude(unguardedPwshNative)).toBe(false)
    expect(mCopilot(encodePs(envBeforePanePayload))).toBe(false)
    expect(mCopilot(encodePs(envBeforePanePayload).replace(PS_EXE, 'C:/Tools/pwsh.exe'))).toBe(
      false
    )

    expect(
      mGrok(
        `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\grok-hook.cmd (call ${devHooks}\\grok-hook.cmd mine 2>nul || exit /b 0)"`
      )
    ).toBe(false)

    // Sibling args on direct keys, nested Claude hooks, and statusLine stay preserved.
    const driveRootPs = (script: string) =>
      encodePs(script).replace(PS_EXE, 'D:/System32/WindowsPowerShell/v1.0/powershell.exe')
    const copilotDriveStop = driveRootPs(
      psBody(`${spHooks}\\copilot-hook.cmd`, { arg: 'Stop', fallback: '{}' })
    )
    const rawNonArrayArgs: { command: string; args?: string[] } = JSON.parse(
      JSON.stringify({ command: copilotDriveStop, args: 'mine' })
    )
    expect(
      removeManagedCommands(
        [
          { powershell: copilotDriveStop, args: ['mine'] },
          { bash: copilotDriveStop, args: ['mine'] },
          rawNonArrayArgs
        ],
        mCopilot
      )
    ).toHaveLength(3)
    const agyAltCmd = driveRootPs(
      psBody(`${spHooks}\\antigravity-stop.cmd`, { fallback: '{"decision":""}' })
    )
    const agyAltBundle = {
      PostAgent: [
        { bash: agyAltCmd, args: ['mine'] },
        { bash: agyAltCmd, Args: ['mine'] }
      ]
    }
    expect(
      bundleHasStaleManagedCommand(
        agyAltBundle,
        createAntigravityManagedCommandMatcher(),
        new Set(['C:\\current'])
      )
    ).toBe(false)
    const agyAltConfig = {
      'orca-status': {
        PostAgent: [
          { bash: agyAltCmd, args: ['mine'] },
          { bash: agyAltCmd, Args: ['mine'] },
          { bash: agyAltCmd }
        ]
      }
    }
    expect(removeInstalledConfig(agyAltConfig)).toBe(true)
    expect(agyAltConfig['orca-status'].PostAgent).toEqual([
      { bash: agyAltCmd, args: ['mine'] },
      { bash: agyAltCmd, Args: ['mine'] }
    ])

    const nestedStringArgsHook: { type: 'command'; command: string; args?: string[] } = JSON.parse(
      JSON.stringify({
        type: 'command',
        command: driveRootPs(psBody(`${spHooks}\\claude-hook.cmd`, { fallback: '{}' })),
        args: 'mine'
      })
    )
    const claudeNestedConfig = {
      hooks: {
        Stop: [
          { hooks: [nestedStringArgsHook, { type: 'command' as const, command: 'echo user' }] }
        ]
      }
    }
    expect(removeManagedHooks(claudeNestedConfig, 'claude-hook.cmd').changed).toBe(false)
    const claudeApplied = applyManagedHooks(
      claudeNestedConfig,
      () => ({ type: 'command', command: `${devHooks}\\claude-hook.cmd` }),
      'claude-hook.cmd',
      getClaudeManagedHookPlan('2.1.353'),
      false
    )
    expect(claudeApplied.hooks?.Stop?.[0]?.hooks).toEqual([
      nestedStringArgsHook,
      { type: 'command', command: 'echo user' }
    ])
    const statusWithArgs = {
      statusLine: {
        type: 'command',
        command: `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} exit 0) & if exist ${devHooks}\\claude-statusline.cmd (call ${devHooks}\\claude-statusline.cmd 2>nul || exit /b 0)"`,
        args: ['mine']
      }
    }
    expect(getStatusLineSlotState(statusWithArgs, 'claude-statusline.cmd')).toBe('user')
    expect(removeManagedStatusLine(statusWithArgs, 'claude-statusline.cmd').changed).toBe(false)
    const extExe = [{ command: 'C:\\Tools\\agent-hooks\\orca-agent-hook.exe', args: ['claude'] }]
    expect(removeManagedCommands(extExe, mClaude)).toHaveLength(1)
    const badNat = `/d /v:off /c 2>nul ${devHooks}\\orca-agent-hook.exe claude || (echo {}& exit 0)`
    expect(parseWindowsNativeHookGuard('X:\\Tools\\cmd.exe', badNat.split(' '))).toBeNull()

    // Cmd-wrapped encoded PowerShell forms (shell-neutral, quoted, argv, unquoted) and Copilot event/arg parity.
    const psSn = psBody(`${spHooks}\\claude-hook.cmd`, { fallback: '{}' })
    const psJc = psBody('C:\\Users\\B %B\\.orca\\agent-hooks\\jcode-hook.cmd')
    const psAgy = psBody(`${spHooks}\\antigravity-pre-tool-use.cmd`)
    const snWrap = `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} (echo {}& exit 0)) & ${encodePs(psSn)}"`
    const aWrap = `'C:\\Windows\\System32\\cmd.exe' /d /v:off /c (${PANE_CMD} exit 0) & ${encodePs(psJc)}`
    const uWrap = `C:\\Windows\\System32\\cmd.exe /d /v:off /c (${PANE_CMD} exit 0) ^& ${encodePs(psAgy)}`
    const mJc = createManagedCommandMatcher('jcode-hook.cmd')
    const mAgy = createManagedCommandMatcher('antigravity-pre-tool-use.cmd')
    const okWraps = [mClaude(snWrap), mJc(aWrap), mAgy(uWrap)]
    expect(okWraps.every(Boolean)).toBe(true)
    const snDr = `D:/System32/cmd.exe /d/v:off/c "(${PANE_CMD} (echo {}& exit 0)) & ${driveRootPs(psSn)}"`
    expect(mClaude(snDr)).toBe(true)
    const legacyPs = encodePs(
      `if (Test-Path -LiteralPath '${spHooks}\\claude-hook.cmd' -PathType Leaf) { & '${spHooks}\\claude-hook.cmd'; exit $LASTEXITCODE }; Write-Output '{}'; exit 0`
    )
    const badCmdPs = [
      snWrap.replace('C:/Windows', 'D:/Windows'),
      snWrap.replace('(echo {}& exit 0)', 'exit 0'),
      `C:/Windows/System32/cmd.exe /d/v:off/c "(${PANE_CMD} (echo {}& exit 0)) & ${legacyPs}"`
    ]
    expect(badCmdPs.some(mClaude)).toBe(false)

    // Edited runtime-home case arms, POSIX operands, empty PS fallback, and malformed elif chains stay preserved.
    const rt = wrapRuntimeHomeHookCommand('claude-hook', { neutralJsonWhenMissing: true })
    expect(
      [
        rt.replace('case "${HOME-}" in ', 'case "${HOME-}" in /custom) echo user ;; '),
        rt.replace(
          '/bin/sh "${HOME-}/.orca/agent-hooks/claude-hook.sh"',
          '/bin/sh "/custom/agent-hooks/claude-hook.sh"'
        ),
        rt.replace(
          '[ -f "${HOME-}/.orca/agent-hooks/claude-hook.sh" ]',
          '[ -f "/custom/agent-hooks/claude-hook.sh" ]'
        ),
        `${rt.slice(0, rt.lastIndexOf(' ;; *) ') + 7)}if ${'[ -n "${HOME-}" ]; then /agent-hooks/claude-hook.sh; elif '.repeat(2000)}bad; then bad; fi ;; esac; fi`,
        `${rt.slice(0, rt.indexOf('; else ', rt.indexOf('-EncodedCommand ')) + 7)}${rt.slice(rt.indexOf('; fi; else '))}`
      ].some(mClaude)
    ).toBe(false)
  })
})
