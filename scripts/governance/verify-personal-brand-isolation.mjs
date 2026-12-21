#!/usr/bin/env node
/**
 * verify-personal-brand-isolation: fail when upstream Stably AI / Orca runtime brand identifiers
 * leak into Orca Personal runtime code or desktop packaging config.
 *
 * Scans `src/` and `config/electron-builder.config.cjs` (excluding tests, fixtures, bot eval
 * harnesses, and `src/renderer/src/i18n/`). Zero dependencies; Node.js >= 18.
 *
 * Exit codes: 0 isolated, 1 brand leak violation, 2 usage or environment error.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const HELP = `Usage: node verify-personal-brand-isolation.mjs [--root <dir>]

Verify that upstream Stably AI / Orca bundle IDs, managed-policy paths, Windows publisher names,
and GitHub repo URLs do not leak into Orca Personal runtime code or electron-builder config.

Options:
  --root <dir>   Repository root to scan (default: cwd).
  -h, --help     Show this help.

Exit codes: 0 ok, 1 brand-isolation violation, 2 usage or environment error.`

class UsageError extends Error {}

const EXTRA_SCAN_FILES = ['config/electron-builder.config.cjs']

const EXCLUDED_PATH_PATTERNS = [
  /(?:^|\/)__tests__\//u,
  /(?:^|\/)__fixtures__\//u,
  /(?:^|\/)testing\//u,
  /\.(?:test|spec)\.[^/]+$/u,
  /\.(?:test-fixture|fixture)\.[^/]+$/u,
  /(?:-fixture-seeds|-test-fixtures)\.[^/]+$/u,
  /^src\/cli\/bot-[^/]+-eval\//u,
  /^src\/renderer\/src\/i18n\//u
]

const UPSTREAM_BUNDLE_ID_ALLOWLIST = new Set([
  // Coexistence check preserves shared ~/.orca/agent-hooks when upstream Orca is installed beside Orca Personal.
  'src/main/uninstall/orca-install-identity.ts'
])

const UPSTREAM_REPO_ALLOWLIST_EXACT = new Set([
  // Upstream PR citation in code comments.
  'src/shared/agent-launch/catalog/tui-agent-config.ts',
  'src/main/ipc/ephemeral-vm/ephemeral-vm-recipe-context.ts',
  // Upstream plugin JSON schema $id base URL and generated plugin template doc link.
  'src/shared/plugins/manifest/plugin-json-schema.ts',
  'src/cli/plugins/authoring/plugin-template-files.ts',
  // CLI help usage examples and bundled plugin-authoring guides that intentionally cite upstream examples.
  'src/cli/specs/automations.ts',
  'src/cli/specs/project.ts',
  'src/cli/specs/worktree-create.ts',
  'src/cli/skills/guides/orca-plugin-authoring.md',
  'src/cli/skills/guides/orca-plugin-authoring/references/manifest.md',
  'src/cli/skills/bundled-skill-guides.ts'
])

const JSDOC_COMMENT_LINE = /^\s*(?:\/\*\*|\*(?:\s|\/|$))/u

const RULES = [
  {
    id: 'upstream-bundle-id',
    pattern: /com\.stablyai\.orca/u,
    message: 'upstream macOS/app bundle ID (use PERSONAL_BRAND.appId)',
    isAllowed: (file) => UPSTREAM_BUNDLE_ID_ALLOWLIST.has(file)
  },
  {
    id: 'upstream-native-assembly-identity',
    pattern: /StablyAI\.Orca\./u,
    message: 'upstream Windows native assembly identity (use Hewenyu.OrcaPersonal.*)',
    isAllowed: () => false
  },
  {
    id: 'upstream-managed-policy-path',
    pattern: /HKLM\\+SOFTWARE\\+Policies\\+StablyAI|\/etc\/orca\/managed-policy\.json/u,
    message: 'upstream managed policy path (derive from managed-policy-paths.ts / PERSONAL_BRAND)',
    isAllowed: () => false
  },
  {
    id: 'upstream-windows-publisher',
    pattern: /Lovecast Inc\. d\/b\/a Stably AI/u,
    message:
      'upstream Windows Authenticode publisher name (use opt-in ORCA_WINDOWS_PUBLISHER_NAMES)',
    isAllowed: () => false
  },
  {
    id: 'upstream-repo-reference',
    pattern:
      /github\.com\/stablyai\/orca(?=[/'"\s`]|$)|raw\.githubusercontent\.com\/stablyai\/orca(?=\/)|['"]stablyai\/orca['"]/u,
    message: 'upstream GitHub repository reference (use PERSONAL_BRAND.releaseRepo)',
    isAllowed: (file, line) =>
      UPSTREAM_REPO_ALLOWLIST_EXACT.has(file) || JSDOC_COMMENT_LINE.test(line)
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
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'src', 'native'],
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
    for (const rootDirName of ['src', 'native']) {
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
    .sort()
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
    const content = readFileSync(join(root, file), 'utf8')
    const lines = content.split(/\r?\n/u)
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
