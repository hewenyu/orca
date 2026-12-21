export const PHASE1_STRIPPED_SURFACE_CODE = 'phase1_surface_disabled'

/**
 * Surfaces explicitly stripped in Orca Personal Phase 1.
 * Keep this table as the single source of truth across main RPC, CLI, and renderer UI boundaries.
 */
export const PERSONAL_PHASE1_SURFACES = {
  remotePairingAndDispatch: false,
  workerToWorkerChat: false,
  nestedLayer3Orchestration: false,
  embeddedBrowser: false
} as const

export const STRIPPED_SETTINGS_SECTION_IDS: ReadonlySet<string> = new Set([
  'servers',
  'ssh',
  'mobile',
  'mobile-emulator',
  'browser'
])

export function isSettingsSectionStrippedInPhase1(sectionId: string): boolean {
  return STRIPPED_SETTINGS_SECTION_IDS.has(sectionId)
}

export function remoteDispatchDisabledMessage(server?: string | null): string {
  const suffix = server?.trim() ? ` (--on ${server.trim()})` : ''
  return `Cross-machine remote pairing and remote dispatch${suffix} are disabled in Orca Personal Phase 1. Run orchestration locally.`
}

export function embeddedBrowserDisabledMessage(): string {
  return 'Embedded Browser is disabled in Orca Personal Phase 1.'
}

export function remotePairingDisabledMessage(): string {
  return 'Cross-machine remote pairing is disabled in Orca Personal Phase 1.'
}
