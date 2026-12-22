#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const HELP = `Usage: node verify-personal-brand-isolation.mjs [--root <dir>]

Verify that upstream Stably AI / Orca bundle IDs, managed-policy paths, Windows publisher names,
GitHub repo URLs, and legacy Orca Personal identifiers do not leak into Sunshine runtime code,
native helpers, packaging scripts, resources, active docs, package.json, Kiln release config,
NSIS hooks, or electron-builder config.

Options:
  --root <dir>   Repository root to scan (default: cwd).
  -h, --help     Show this help.

Exit codes: 0 ok, 1 brand-isolation violation, 2 usage or environment error.`

class UsageError extends Error {}

const SCAN_DIRS = ['src', 'native', 'config/scripts', 'docs', 'resources']

const EXTRA_SCAN_FILES = [
  'config/electron-builder.config.cjs',
  'config/dev-app-update.yml',
  'config/nsis/orca-installer-hooks.nsh',
  'config/nsis/orca-process-check.nsh',
  '.kiln/workflows/release.yml',
  'package.json'
]

const BINARY_FILE_EXTENSION_PATTERN =
  /\.(?:png|jpe?g|gif|webp|icns|ico|mp3|wav|ogg|flac|woff2?|ttf|otf|eot|pdf|zip|gz|tar|tgz|wasm|node|bin|exe|dll|dylib|so|o|a|bmp|tiff?|heic|mp4|webm|mov)$/iu

const EXCLUDED_PATH_PATTERNS = [
  BINARY_FILE_EXTENSION_PATTERN,
  /(?:^|\/)__tests__\//u,
  /(?:^|\/)__fixtures__\//u,
  /(?:^|\/)testing\//u,
  /\.(?:test|spec)\.[^/]+$/u,
  /\.(?:test-fixture|fixture)\.[^/]+$/u,
  /(?:-fixture-seeds|-test-fixtures)\.[^/]+$/u,
  /^src\/cli\/bot-[^/]+-eval\//u,
  /^src\/renderer\/src\/i18n\//u,
  /^config\/scripts\/locale-catalog\//u,
  /^docs\/archive\//u,
  /^docs\/schemas\/plugins\//u,
  /^docs\/reference\/plugin-/u
]

function flattenAllowlist(groups) {
  return new Set(Object.values(groups).flat())
}

const UPSTREAM_BUNDLE_ID_ALLOWLIST = flattenAllowlist({
  sideBySideUninstallCoexistence: ['src/main/uninstall/orca-install-identity.ts'],
  governanceAndTccReferenceDocs: [
    'docs/packaging-and-sync.md',
    'docs/agents-md-refs/macos-daemon-tcc-attribution.md'
  ],
  upstreamTerminalHostBundleHeaderComment: [
    'config/scripts/macos/terminal-host-bundle/macos-terminal-host-bundle.cjs'
  ]
})

const UPSTREAM_WINDOWS_PUBLISHER_ALLOWLIST = flattenAllowlist({
  upstreamWindowsSigningAndLegacyManifestScripts: [
    'config/scripts/desktop-distribution/windows/verify-windows-azure-twin.mjs',
    'config/scripts/release/publication/freeze-windows-legacy-manifests.mjs'
  ]
})

const UPSTREAM_REPO_ALLOWLIST = flattenAllowlist({
  upstreamRemoteSyncContractDoc: ['docs/packaging-and-sync.md'],
  upstreamPrAndIssueCitations: [
    'src/shared/agent-launch/catalog/tui-agent-config.ts',
    'src/main/ipc/ephemeral-vm/ephemeral-vm-recipe-context.ts',
    'config/scripts/ci/sharding/ci-shard-timings.md',
    'config/scripts/windows-apphang-repro/repro-windows-apphang-terminal-activation.mjs',
    'docs/agents-md-refs/macos-daemon-tcc-attribution.md'
  ],
  pluginSchemaAndTemplateLinks: [
    'src/shared/plugins/manifest/plugin-json-schema.ts',
    'src/cli/plugins/authoring/plugin-template-files.ts'
  ],
  cliHelpTypeAndSkillExamples: [
    'src/cli/specs/automations.ts',
    'src/cli/specs/project.ts',
    'src/cli/specs/worktree-create.ts',
    'src/cli/skills/guides/orca-plugin-authoring.md',
    'src/cli/skills/guides/orca-plugin-authoring/references/manifest.md',
    'src/cli/skills/bundled-skill-guides.ts',
    'src/shared/github/projects/project-types.ts'
  ],
  upstreamReleaseAndMobileScripts: [
    'config/scripts/mobile-crash/symbolicate-mobile-crash.mjs',
    'config/scripts/release/operations/setup-hourly-release-token.sh',
    'config/scripts/release/publication/assert-github-release-is-draft.mjs',
    'config/scripts/release/publication/create-draft-release.mjs',
    'config/scripts/release/publication/freeze-windows-legacy-manifests.mjs',
    'config/scripts/release/publication/publish-complete-draft-releases.mjs',
    'config/scripts/release/publication/verify-release-required-assets.mjs',
    'config/scripts/release/publication/windows-arm64-carry-forward.mjs',
    'config/scripts/release/versioning/latest-stable-release.mjs'
  ]
})

const LEGACY_PERSONAL_BRAND_ALLOWLIST = flattenAllowlist({
  packagingGovernanceGateDoc: ['docs/packaging-and-sync.md']
})

const RULES = [
  {
    id: 'upstream-bundle-id',
    pattern: /com\.stablyai\.orca/iu,
    message: 'upstream macOS/app bundle ID (use PERSONAL_BRAND.appId)',
    isAllowed: (file) => UPSTREAM_BUNDLE_ID_ALLOWLIST.has(file)
  },
  {
    id: 'upstream-native-assembly-identity',
    pattern: /(?<![\w.])StablyAI\.Orca\./iu,
    message: 'upstream Windows native assembly identity (use Hewenyu.Sunshine.*)',
    isAllowed: () => false
  },
  {
    id: 'stale-orca-personal-brand',
    pattern:
      /Orca Personal|orca-personal|com\.hewenyu\.orca\.personal|Hewenyu\.OrcaPersonal|(?<![\w.])OrcaPersonal(?:\.|\b)|orca-dev-personal/iu,
    message: 'legacy Orca Personal brand identifier (use Sunshine / PERSONAL_BRAND)',
    isAllowed: (file) => LEGACY_PERSONAL_BRAND_ALLOWLIST.has(file)
  },
  {
    id: 'upstream-managed-policy-path',
    pattern:
      /(?:(?:HKLM|HKEY_LOCAL_MACHINE)\\+)?SOFTWARE\\+Policies\\+StablyAI|\/etc\/orca\/managed-policy\.json/iu,
    message: 'upstream managed policy path (derive from managed-policy-paths.ts / PERSONAL_BRAND)',
    isAllowed: () => false
  },
  {
    id: 'upstream-windows-publisher',
    pattern: /Lovecast Inc\. d\/b\/a Stably AI/iu,
    message:
      'upstream Windows Authenticode publisher name (use opt-in ORCA_WINDOWS_PUBLISHER_NAMES)',
    isAllowed: (file) => UPSTREAM_WINDOWS_PUBLISHER_ALLOWLIST.has(file)
  },
  {
    id: 'upstream-repo-reference',
    pattern:
      /github\.com\/stablyai\/orca(?=[/'"\s`)\]>.,;?#]|$)|raw\.githubusercontent\.com\/stablyai\/orca(?=\/)|['"]stablyai\/orca['"]/iu,
    message: 'upstream GitHub repository reference (use PERSONAL_BRAND.releaseRepo)',
    isAllowed: (file) => UPSTREAM_REPO_ALLOWLIST.has(file)
  }
]

function parseArgs(argv) {
  const options = { root: process.cwd(), help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      options.help = true
    } else if (arg === '--root') {
      const value = argv[++i]
      if (value === undefined || value.startsWith('-')) {
        throw new UsageError('--root requires a directory path')
      }
      options.root = value
    } else {
      throw new UsageError(`unknown argument: ${arg}`)
    }
  }
  return options
}

function isGitWorkTree(root) {
  try {
    return (
      execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      }).trim() === 'true'
    )
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false
    }
    const stderr = String(error.stderr ?? '')
    if (/not a git repository/iu.test(stderr)) {
      return false
    }
    throw new UsageError(`git rev-parse failed in ${root}: ${stderr.trim() || error.message}`)
  }
}

function listCandidateFiles(root) {
  const candidates = new Set()
  if (isGitWorkTree(root)) {
    let output
    try {
      output = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', ...SCAN_DIRS],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      )
    } catch (error) {
      throw new UsageError(`git ls-files failed: ${String(error.stderr || error.message).trim()}`)
    }
    for (const file of output.split('\0')) {
      if (!file) {
        continue
      }
      const stat = lstatSync(join(root, file), { throwIfNoEntry: false })
      if (stat?.isFile()) {
        candidates.add(file)
      }
    }
  } else {
    for (const rootDirName of SCAN_DIRS) {
      const scanDir = join(root, rootDirName)
      if (existsSync(scanDir)) {
        const walk = (dir) => {
          for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === '.git' || entry.name === 'node_modules') {
              continue
            }
            const full = join(dir, entry.name)
            if (entry.isDirectory()) {
              walk(full)
            } else if (entry.isFile()) {
              candidates.add(relative(root, full).split(sep).join('/'))
            }
          }
        }
        walk(scanDir)
      }
    }
  }
  for (const extra of EXTRA_SCAN_FILES) {
    const stat = lstatSync(join(root, extra), { throwIfNoEntry: false })
    if (stat?.isFile()) {
      candidates.add(extra)
    }
  }
  return [...candidates]
    .filter((file) => !EXCLUDED_PATH_PATTERNS.some((pattern) => pattern.test(file)))
    .sort((left, right) => left.localeCompare(right))
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return 0
  }
  const root = resolve(options.root)
  const files = listCandidateFiles(root)
  if (files.length === 0) {
    throw new UsageError(`no files found to scan under ${root}`)
  }

  const violations = []
  for (const file of files) {
    const raw = readFileSync(join(root, file))
    if (raw.subarray(0, 8192).includes(0)) {
      continue
    }
    const lines = raw.toString('utf8').split(/\r?\n/u)
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index]
      for (const rule of RULES) {
        if (!rule.pattern.test(line)) {
          continue
        }
        if (rule.isAllowed(file, line)) {
          continue
        }
        violations.push(`${file}:${index + 1} [${rule.id}] ${rule.message}: ${line.trim()}`)
      }
    }
  }

  if (violations.length > 0) {
    console.error(`verify-personal-brand-isolation failed (${violations.length} violation(s)):`)
    for (const violation of violations) {
      console.error(`  ${violation}`)
    }
    return 1
  }

  console.log(`verify-personal-brand-isolation: ${files.length} file(s) clean (0 violations).`)
  return 0
}

try {
  process.exitCode = main()
} catch (error) {
  if (error instanceof UsageError) {
    console.error(`verify-personal-brand-isolation: ${error.message}\nRun with --help for usage.`)
    process.exitCode = 2
  } else {
    throw error
  }
}
