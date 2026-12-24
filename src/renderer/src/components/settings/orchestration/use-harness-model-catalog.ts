import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useShallow } from '@/store/shallow'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import {
  hostModelCatalogGeneration,
  readHostModelCatalogSnapshot,
  recordHostModelCatalogSnapshot,
  subscribeHostModelCatalogForgotten
} from '@/runtime/native-chat/model-catalogs/host-model-catalog-snapshots'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { structuredAgentSessionHostSupports } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-support'
import {
  readAntigravityChatCatalogVersion,
  subscribeAntigravityChatSignIns
} from '@/runtime/provider-accounts/sign-in/antigravity-chat-sign-in-status'
import type { AgentSessionModelCatalogResult } from '../../../../../shared/agent-session/agent-session-wire'
import { AGENT_SESSION_MODEL_CATALOG_RELIST_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import {
  readAgentSessionUnavailable,
  type AgentSessionUnavailable
} from '../../../../../shared/agent-session/failures/agent-session-availability'
import {
  HOST_MODEL_CATALOG_ACCOUNT_SETTINGS,
  withoutUnprovenNewLaunchDefault
} from '../../../../../shared/agent-session/options/model-catalog/host-model-catalog-snapshot-rules'
import { joinHostModelListingWait } from '../../../../../shared/agent-session/options/model-catalog/host-model-listing-waits'
import type { AgentSessionModelOption } from '../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import {
  modelPickerSections,
  type ModelPickerRow
} from '../../../../../shared/agent-session/options/model-catalog/legacy-agent-models'
import { toOrcaAgentId, type PersonalHarnessId } from '../../../../../shared/personal/agent-slots'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export const LOCAL_HARNESS_CATALOG_TARGET: RuntimeClientTarget = { kind: 'local' }
export const HARNESS_MODEL_CATALOG_LAUNCH = { newLaunch: true, seedsModel: true } as const
export const ORCHESTRATION_ORCA_AGENTS = ['antigravity', 'claude', 'codex'] as const

export type HarnessCatalogModel = ModelPickerRow<AgentSessionModelOption>

export type UseHarnessModelCatalogResult = {
  models: HarnessCatalogModel[]
  loading: boolean
  refreshing: boolean
  unavailable: AgentSessionUnavailable | null
  origin: AgentSessionModelCatalogResult['origin']
  fetchedAt: number | undefined
  refresh: () => void
}

type ScopeKey = {
  agent: string
  accountSettings: readonly unknown[]
  forgottenGeneration: number
  antigravityVersion: number
}

type FetchState = ScopeKey & {
  refreshNonce: number
  catalog: AgentSessionModelCatalogResult | undefined
  inFlight: boolean
  refreshing: boolean
}

type RefreshRequest = ScopeKey & { nonce: number }

const subscribeToNothing = (): (() => void) => () => {}

let localSnapshotVersion = 0
const localSnapshotListeners = new Set<() => void>()

export function notifyHarnessModelCatalogSnapshotsUpdated(): void {
  localSnapshotVersion += 1
  localSnapshotListeners.forEach((listener) => listener())
}

function subscribeLocalSnapshotUpdates(listener: () => void): () => void {
  localSnapshotListeners.add(listener)
  const unsubscribeForgotten = subscribeHostModelCatalogForgotten(listener)
  return () => {
    localSnapshotListeners.delete(listener)
    unsubscribeForgotten()
  }
}

function readLocalGeneration(): number {
  return hostModelCatalogGeneration(LOCAL_HARNESS_CATALOG_TARGET)
}

function readLocalSnapshotVersion(): number {
  return localSnapshotVersion + readLocalGeneration()
}

export function useHarnessModelCatalogSnapshotVersion(): number {
  return useSyncExternalStore(subscribeLocalSnapshotUpdates, readLocalSnapshotVersion, () => 0)
}

function sameScope(left: ScopeKey | null, right: ScopeKey): boolean {
  return (
    left !== null &&
    left.agent === right.agent &&
    left.accountSettings === right.accountSettings &&
    left.forgottenGeneration === right.forgottenGeneration &&
    left.antigravityVersion === right.antigravityVersion
  )
}

function recordSettledSnapshot(
  agent: string,
  result: AgentSessionModelCatalogResult,
  expectedGeneration: number
): void {
  if (readLocalGeneration() !== expectedGeneration) {
    return
  }
  const hasModels = result.origin !== 'unknown' && result.models.length > 0
  const isTerminalEmpty =
    result.listingInProgress !== true && result.waitExpired !== true && !hasModels
  if (!hasModels && !isTerminalEmpty) {
    return
  }
  recordHostModelCatalogSnapshot(LOCAL_HARNESS_CATALOG_TARGET, agent, null, result)
  notifyHarnessModelCatalogSnapshotsUpdated()
}

function buildListingWaitKey(scope: ScopeKey): string {
  return [
    'orchestration-model-catalog',
    'local',
    scope.agent,
    String(scope.forgottenGeneration),
    String(scope.antigravityVersion),
    ...scope.accountSettings.map((value) => JSON.stringify(value ?? null))
  ].join('\u0000')
}

export function useHarnessModelCatalog(
  harness: PersonalHarnessId,
  selectedModel?: string
): UseHarnessModelCatalogResult {
  const agent = toOrcaAgentId(harness)
  const accountSettings = useAppStoreFields(
    ['settings'],
    useShallow((state) => HOST_MODEL_CATALOG_ACCOUNT_SETTINGS.map((name) => state.settings?.[name]))
  )
  const forgottenGeneration = useSyncExternalStore(
    subscribeHostModelCatalogForgotten,
    readLocalGeneration,
    () => 0
  )
  const antigravityVersion = useSyncExternalStore(
    agent === 'antigravity' ? subscribeAntigravityChatSignIns : subscribeToNothing,
    () =>
      agent === 'antigravity' ? readAntigravityChatCatalogVersion(LOCAL_HARNESS_CATALOG_TARGET) : 0,
    () => 0
  )
  const [refreshRequest, setRefreshRequest] = useState<RefreshRequest | null>(null)
  const [fetchState, setFetchState] = useState<FetchState | null>(null)
  const consumedRefreshNonceRef = useRef(0)

  const scope: ScopeKey = { agent, accountSettings, forgottenGeneration, antigravityVersion }
  const refreshNonce = sameScope(refreshRequest, scope) ? (refreshRequest?.nonce ?? 0) : 0

  const refresh = useCallback(() => {
    setRefreshRequest((current) => ({
      agent,
      accountSettings,
      forgottenGeneration,
      antigravityVersion,
      nonce: (current?.nonce ?? 0) + 1
    }))
  }, [agent, accountSettings, forgottenGeneration, antigravityVersion])

  useEffect(() => {
    let stale = false
    let leaveWait: (() => void) | null = null
    const isRefresh = refreshNonce > 0 && consumedRefreshNonceRef.current !== refreshNonce
    if (isRefresh) {
      consumedRefreshNonceRef.current = refreshNonce
    }
    const nextScope: ScopeKey = { agent, accountSettings, forgottenGeneration, antigravityVersion }
    const waitKey = buildListingWaitKey(nextScope)
    const updateState = (
      catalog: AgentSessionModelCatalogResult | undefined,
      inFlight: boolean,
      keepPreviousOnUnknown = false
    ): void => {
      setFetchState((current) => {
        const previous = sameScope(current, nextScope) ? current?.catalog : undefined
        const resolved =
          catalog === undefined || (keepPreviousOnUnknown && catalog.origin === 'unknown')
            ? (previous ?? catalog)
            : catalog
        return {
          ...nextScope,
          refreshNonce,
          catalog: resolved,
          inFlight,
          refreshing: inFlight ? isRefresh : false
        }
      })
    }

    updateState(undefined, true, true)

    const start = async (): Promise<void> => {
      try {
        const sendRelist =
          isRefresh &&
          (await structuredAgentSessionHostSupports(
            LOCAL_HARNESS_CATALOG_TARGET,
            AGENT_SESSION_MODEL_CATALOG_RELIST_RUNTIME_CAPABILITY
          ))
        if (stale) {
          return
        }
        const result = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
          LOCAL_HARNESS_CATALOG_TARGET,
          'agentSession.modelCatalog',
          sendRelist ? { agent, relist: true } : { agent }
        )
        if (stale) {
          return
        }
        recordSettledSnapshot(agent, result, forgottenGeneration)
        const needsWait = result.listingInProgress === true || result.waitExpired === true
        updateState(result, needsWait, needsWait)
        if (!needsWait) {
          return
        }
        leaveWait = joinHostModelListingWait(
          waitKey,
          () =>
            callStructuredAgentSession<AgentSessionModelCatalogResult>(
              LOCAL_HARNESS_CATALOG_TARGET,
              'agentSession.modelCatalog',
              { agent, waitForListing: true }
            ),
          (waited) => {
            if (stale) {
              return
            }
            if (!waited) {
              updateState(undefined, false)
              return
            }
            recordSettledSnapshot(agent, waited, forgottenGeneration)
            const stillWaiting = waited.listingInProgress === true
            updateState(waited, stillWaiting, stillWaiting)
          }
        )
      } catch {
        if (!stale) {
          updateState(undefined, false)
        }
      }
    }

    void start()
    return () => {
      stale = true
      leaveWait?.()
    }
  }, [agent, accountSettings, forgottenGeneration, antigravityVersion, refreshNonce])

  const cachedSnapshot = readHostModelCatalogSnapshot(
    LOCAL_HARNESS_CATALOG_TARGET,
    agent,
    HARNESS_MODEL_CATALOG_LAUNCH
  )
  const matchingState = sameScope(fetchState, scope) ? fetchState : null
  const pendingRefresh =
    refreshNonce > 0 && (!matchingState || matchingState.refreshNonce !== refreshNonce)
  const inFlight = !matchingState || pendingRefresh || matchingState.inFlight
  const refreshing = pendingRefresh || (matchingState?.refreshing ?? false)
  const loading = inFlight && !refreshing

  const effectiveRawCatalog = matchingState?.catalog ?? cachedSnapshot
  const normalizedCatalog = effectiveRawCatalog
    ? withoutUnprovenNewLaunchDefault(effectiveRawCatalog)
    : undefined
  const listedCatalog =
    normalizedCatalog && normalizedCatalog.origin !== 'unknown' ? normalizedCatalog : undefined

  const models = useMemo<HarnessCatalogModel[]>(() => {
    if (!listedCatalog) {
      return []
    }
    const sections = modelPickerSections({
      agent,
      models: listedCatalog.models,
      current: selectedModel,
      expanded: true
    })
    return [...sections.rows, ...(sections.legacy?.rows ?? [])]
  }, [agent, listedCatalog, selectedModel])

  return {
    models,
    loading,
    refreshing,
    unavailable: readAgentSessionUnavailable(effectiveRawCatalog?.unavailable),
    origin: normalizedCatalog?.origin ?? 'unknown',
    fetchedAt: listedCatalog?.fetchedAt,
    refresh
  }
}
