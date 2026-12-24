#!/usr/bin/env node
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const scriptDir = import.meta.dirname
const source = path.join(scriptDir, '../launch/orca-dev.mjs')
const personalBrand = JSON.parse(
  readFileSync(
    path.join(scriptDir, '../../../../src/shared/app-lifecycle/identity/personal-brand.json'),
    'utf8'
  )
)
const devCliCommand = personalBrand.devCliCommandName

const commandPath =
  process.platform === 'darwin' || process.platform === 'linux'
    ? `/usr/local/bin/${devCliCommand}`
    : null

if (!commandPath) {
  console.log(`[${devCliCommand}] Skipping global symlink (unsupported platform).`)
  process.exit(0)
}

function isDanglingSymlink(target) {
  try {
    return lstatSync(target).isSymbolicLink() && !existsSync(target)
  } catch {
    return false
  }
}

function isOwnedByUs(target) {
  try {
    if (!lstatSync(target).isSymbolicLink()) {
      return false
    }
    return readlinkSync(target) === source
  } catch {
    return false
  }
}

// existsSync follows the link, so a link to a removed checkout reads as absent and `ln` then fails.
if (isDanglingSymlink(commandPath)) {
  console.error(
    `[${devCliCommand}] ${commandPath} points to ${readlinkSync(commandPath)}, which no longer exists, so ${devCliCommand} runs nothing. Point it at this checkout with:\n` +
      `  sudo ln -sf ${source} ${commandPath}`
  )
  process.exit(0)
}

if (existsSync(commandPath)) {
  if (isOwnedByUs(commandPath)) {
    console.log(`[${devCliCommand}] ${commandPath} already points to dev CLI.`)
    process.exit(0)
  }
  console.error(
    `[${devCliCommand}] ${commandPath} exists but is not our symlink. Remove it manually if you want the dev CLI installed globally.`
  )
  process.exit(0)
}

try {
  execFileSync('ln', ['-s', source, commandPath], { stdio: 'inherit' })
  console.log(`[${devCliCommand}] Symlinked ${commandPath} → ${source}`)
} catch {
  console.log(
    `[${devCliCommand}] Could not create ${commandPath} (permission denied). Run once with:\n` +
      `  sudo ln -s ${source} ${commandPath}`
  )
}
