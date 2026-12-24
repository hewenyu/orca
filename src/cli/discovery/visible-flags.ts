import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'
import { effectiveAllowedFlags, supportsBrowserPageFlag } from '../arguments/args'
import type { CommandSpec } from './command-spec'

const REMOTE_SERVER_ON_COMMANDS = new Set([
  'orchestration worker-start',
  'orchestration worker-list',
  'orchestration send',
  'orchestration reply',
  'orchestration request-show',
  'bot create'
])

const REMOTE_HOST_FLAG_COMMANDS = new Set([
  'open',
  'worktree create',
  'repo hide',
  'repo unhide',
  'automations create',
  'automations edit',
  'project setups',
  'project setup-update',
  'project setup-delete'
])

const SERVE_PAIRING_FLAG_COMMANDS = new Set(['serve', 'serve service install'])
const SERVE_PAIRING_FLAGS = new Set([
  'pairing-address',
  'allow-public',
  'refuse-public',
  'mobile-pairing',
  'no-pairing',
  'grant-desktop-control'
])

const BROWSER_PAGE_FLAG_COMMANDS = new Set([
  'bot google-setup start',
  'bot google-setup set',
  'tab show',
  'tab annotations',
  'tab switch',
  'tab close',
  'tab profile set',
  'tab profile show',
  'tab profile use-default',
  'tab profile clone'
])

export function visibleAllowedFlags(spec: CommandSpec): string[] {
  const command = spec.path.join(' ')
  return effectiveAllowedFlags(spec).filter((flag) => {
    if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
      if (
        flag === 'pairing-code' ||
        flag === 'environment' ||
        flag === 'on-client' ||
        flag === 'include-remote' ||
        flag === 'parent-environment'
      ) {
        return false
      }
      if (flag === 'on' && REMOTE_SERVER_ON_COMMANDS.has(command)) {
        return false
      }
      if (flag === 'host' && REMOTE_HOST_FLAG_COMMANDS.has(command)) {
        return false
      }
      if (SERVE_PAIRING_FLAG_COMMANDS.has(command) && SERVE_PAIRING_FLAGS.has(flag)) {
        return false
      }
      if (command === 'pair' && (flag === 'relay' || flag === 'grant-desktop-control')) {
        return false
      }
      if (command === 'pair mobile' && flag === 'target-host') {
        return false
      }
    }
    if (!PERSONAL_PHASE1_SURFACES.bots) {
      if (command === 'open' && flag === 'bot') {
        return false
      }
      if (
        command === 'orchestration send' &&
        (flag === 'chat' || flag === 'item' || flag === 'file')
      ) {
        return false
      }
      if (command === 'orchestration worker-start' && flag === 'item') {
        return false
      }
    }
    if (!PERSONAL_PHASE1_SURFACES.externalTaskIntegrations) {
      if (
        (command === 'worktree create' || command === 'worktree set') &&
        (flag === 'linear-issue' || flag === 'gitlab-issue' || flag === 'gitlab-mr')
      ) {
        return false
      }
      if (
        (command === 'worktree create' || command === 'reference add') &&
        flag === 'reference-site'
      ) {
        return false
      }
    }
    if (!PERSONAL_PHASE1_SURFACES.embeddedBrowser) {
      if (flag === 'browser-profile') {
        return false
      }
      if (
        flag === 'page' &&
        (supportsBrowserPageFlag(spec) || BROWSER_PAGE_FLAG_COMMANDS.has(command))
      ) {
        return false
      }
    }
    return true
  })
}
