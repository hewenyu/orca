import { translate } from '@/i18n/i18n'
import { PERSONAL_PHASE1_SURFACES } from '../../../../shared/personal/phase1-surface-policy'

export function shouldOpenWorkspacePortInOrcaBrowser(
  settings: { openLinksInApp?: boolean } | null | undefined
): boolean {
  if (!PERSONAL_PHASE1_SURFACES.embeddedBrowser) {
    return false
  }
  return settings?.openLinksInApp === true
}

function isMacShortcutPlatform(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac')
}

export function getPortSystemBrowserHint(isMac: boolean = isMacShortcutPlatform()): string {
  return translate(
    'auto.lib.workspacePortBrowserOpen.systemBrowserHint',
    '{{shortcut}}+click to open in the system browser',
    { shortcut: isMac ? '⇧⌘' : '⇧+Ctrl' }
  )
}

export function getPortOpenBrowserTooltipLabel(openLabel: string, isMac?: boolean): string {
  if (!PERSONAL_PHASE1_SURFACES.embeddedBrowser) {
    return openLabel
  }
  return translate('auto.lib.workspacePortBrowserOpen.tooltip', '{{label}}. {{hint}}', {
    label: openLabel,
    hint: getPortSystemBrowserHint(isMac)
  })
}

type PortOpenClickEvent = Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey'>

export function resolvePortOpenInOrcaBrowser({
  settings,
  event,
  isMac
}: {
  settings: { openLinksInApp?: boolean } | null | undefined
  event?: PortOpenClickEvent | null
  isMac: boolean
}): boolean {
  // Shift+Cmd/Ctrl forces external browser; keyboard/context-menu opens without pointer events retain saved settings.
  if (event?.shiftKey && (isMac ? event.metaKey : event.ctrlKey)) {
    return false
  }
  return shouldOpenWorkspacePortInOrcaBrowser(settings)
}

export function workspacePortTargetUnavailableReason(): string {
  return translate(
    'auto.lib.workspacePorts.targetUnavailable',
    'Workspace ports are unavailable for this execution host.'
  )
}

export function formatWorkspacePortOpenFailure(
  error: unknown,
  fallback: string
): { ok: false; reason: string } {
  const message = error instanceof Error ? error.message : String(error)
  return { ok: false, reason: message || fallback }
}

export async function runWorkspacePortSystemBrowserOpener(
  opener: (() => Promise<void>) | null,
  unavailableReason: string = workspacePortTargetUnavailableReason()
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!opener) {
    return { ok: false, reason: unavailableReason }
  }
  try {
    await opener()
    return { ok: true }
  } catch (error) {
    return formatWorkspacePortOpenFailure(error, 'Failed to open system browser.')
  }
}
