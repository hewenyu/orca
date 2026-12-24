import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'

// Codex's read-only Seatbelt profile denies writes outside a few devices (#72498).
const DENY_WRITES_PROFILE =
  '(version 1)(allow default)(deny file-write*)(allow file-write* (literal "/dev/null"))'

function createMockBundle(minimumSystemVersion, { agentsBody = 'echo agents\n' } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'sunshine-darwin-cli-')))
  onTestFinished(() => rmSync(home, { recursive: true, force: true }))
  const contents = join(home, 'Sunshine.app', 'Contents')
  const launcher = join(contents, 'Resources', 'bin', 'sunshine')
  const electron = join(contents, 'MacOS', 'Sunshine')
  const agentsContents = join(contents, 'Helpers', 'Sunshine Agents.app', 'Contents')
  const agents = join(agentsContents, 'MacOS', 'Sunshine Agents')
  for (const file of [launcher, electron, agents]) {
    mkdirSync(dirname(file), { recursive: true })
  }
  copyFileSync('resources/darwin/bin/sunshine', launcher)
  writeFileSync(electron, '#!/bin/sh\necho electron\n', { mode: 0o755 })
  writeFileSync(agents, `#!/bin/sh\n${agentsBody}`, { mode: 0o755 })
  writeFileSync(
    join(agentsContents, 'Info.plist'),
    `<plist><dict>\n<key>LSMinimumSystemVersion</key>\n<string>${minimumSystemVersion}</string>\n</dict></plist>\n`
  )
  return { home, launcher }
}

function runLauncherWithoutWrites(minimumSystemVersion, extraEnv = {}, options = {}) {
  const { home, launcher } = createMockBundle(minimumSystemVersion, options)
  // /bin/bash is the 3.2 build that backs here-strings with temp files; newer bash uses pipes.
  return spawnSync('sandbox-exec', ['-p', DENY_WRITES_PROFILE, '/bin/bash', launcher, 'status'], {
    env: { HOME: home, PATH: process.env.PATH, ORCA_DISABLE_BUN_AOT_RUNTIME: '1', ...extraEnv },
    encoding: 'utf8'
  })
}

describe.skipIf(process.platform !== 'darwin')(
  'darwin CLI launcher without temp-file writes',
  () => {
    it('runs the packaged Node helper when macOS meets its minimum', () => {
      const { stdout, stderr, status } = runLauncherWithoutWrites('10.0')
      expect(stderr).toBe('')
      expect(status).toBe(0)
      expect(stdout.trim()).toBe('agents')
    })

    it('falls back to Electron when the helper needs a newer macOS', () => {
      const { stdout, stderr, status } = runLauncherWithoutWrites('999.0')
      expect(stderr).toBe('')
      expect(status).toBe(0)
      expect(stdout.trim()).toBe('electron')
    })

    it('hands off via SUNSHINE_CLI_COMMAND and ignores upstream ORCA_CLI_COMMAND', () => {
      const { home, launcher } = createMockBundle('10.0', {
        agentsBody: 'printf "agents:%s\\n" "${ORCA_USER_DATA_PATH-<unset>}"\n'
      })
      const upstreamOrca = join(home, 'Orca.app', 'Contents', 'Resources', 'bin', 'orca')
      const sunshineSession = join(home, 'session-bin', 'sunshine')
      for (const file of [upstreamOrca, sunshineSession]) {
        mkdirSync(dirname(file), { recursive: true })
      }
      writeFileSync(upstreamOrca, '#!/bin/sh\necho upstream-orca\n', { mode: 0o755 })
      writeFileSync(
        sunshineSession,
        '#!/bin/sh\nprintf "handoff:%s\\n" "${SUNSHINE_CLI_HANDOFF:-}"\n',
        { mode: 0o755 }
      )

      const fromOrcaTerminal = spawnSync('/bin/bash', [launcher, 'status'], {
        env: {
          HOME: home,
          PATH: process.env.PATH,
          ORCA_DISABLE_BUN_AOT_RUNTIME: '1',
          ORCA_CLI_COMMAND: upstreamOrca,
          ORCA_USER_DATA_PATH: join(home, 'Library', 'Application Support', 'orca')
        },
        encoding: 'utf8'
      })
      expect(fromOrcaTerminal.status).toBe(0)
      expect(fromOrcaTerminal.stdout.trim()).toBe('agents:<unset>')

      const pinnedSelfWithUpstreamProfile = spawnSync('/bin/bash', [launcher, 'status'], {
        env: {
          HOME: home,
          PATH: process.env.PATH,
          ORCA_DISABLE_BUN_AOT_RUNTIME: '1',
          SUNSHINE_CLI_COMMAND: launcher,
          ORCA_USER_DATA_PATH: join(home, 'Library', 'Application Support', 'orca')
        },
        encoding: 'utf8'
      })
      expect(pinnedSelfWithUpstreamProfile.status).toBe(0)
      expect(pinnedSelfWithUpstreamProfile.stdout.trim()).toBe('agents:<unset>')

      const withExplicitSunshineData = spawnSync('/bin/bash', [launcher, 'status'], {
        env: {
          HOME: home,
          PATH: process.env.PATH,
          ORCA_DISABLE_BUN_AOT_RUNTIME: '1',
          ORCA_CLI_COMMAND: upstreamOrca,
          ORCA_USER_DATA_PATH: join(home, 'Library', 'Application Support', 'orca'),
          SUNSHINE_USER_DATA_PATH: join(home, 'custom-sunshine')
        },
        encoding: 'utf8'
      })
      expect(withExplicitSunshineData.status).toBe(0)
      expect(withExplicitSunshineData.stdout.trim()).toBe(`agents:${join(home, 'custom-sunshine')}`)

      const withSunshineHandoff = spawnSync('/bin/bash', [launcher, 'status'], {
        env: {
          HOME: home,
          PATH: process.env.PATH,
          ORCA_DISABLE_BUN_AOT_RUNTIME: '1',
          SUNSHINE_CLI_COMMAND: sunshineSession
        },
        encoding: 'utf8'
      })
      expect(withSunshineHandoff.status).toBe(0)
      expect(withSunshineHandoff.stdout.trim()).toBe(`handoff:${sunshineSession}`)
    })
  }
)
