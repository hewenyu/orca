import { reenterPackagedElectron } from './app-launch/packaged-cli-interpreter'
import { randomUUID } from 'node:crypto'
import type {
  CliStatusResult,
  RuntimeStatus
} from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  isDurableMutation,
  isOrchestrationMutation,
  isTerminalPromptMutation,
  orchestrationMigrationData
} from '../../shared/orchestration/orchestration-rpc-contract'
import { getDefaultUserDataPath } from './profile/metadata'
import { getCliStatus, getOfflineRuntimeAdmission } from './status/status'
import type { OfflineRuntimeAdmission } from './status/status'
import { RuntimeRestartWait } from './connection/runtime-restart-wait'
import { sendLocalRuntimeRequest } from './connection/local-runtime-send'
import { attachMutationRecovery } from './connection/client-error-recovery'
import { RuntimeClientError, RuntimeRpcFailureError } from './connection/types'
import type { OrchestrationContractProbe, RuntimeCallOptions } from './connection/types'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import {
  attachDurableMutationRecovery,
  attachLegacyTerminalPromptRecovery,
  attachUnverifiedTerminalPromptRecovery,
  didAnotherRuntimeHandleTerminalPrompt
} from './connection/terminal-prompt-mutation-recovery'
import {
  createRuntimeSourceFence,
  type RuntimeSourceFence
} from './connection/runtime-source-fence'
import { ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY } from '../../shared/orchestration/orchestration-runtime-capabilities'
import { buildRuntimeRequestEnvelope } from './connection/runtime-request-envelope'
import { OrchestrationRequestEvidence } from '../orchestration/identity/orchestration-compatibility-envelope'
import { resolveRuntimeMethodTimeoutMs } from './connection/runtime-request-timeout'
import {
  buildOrchestrationRecoveryCommand,
  resolveOrchestrationCliExecutable
} from '../orchestration/recovery/orchestration-recovery-command'
import { loadOpenLocalOrca } from './client-lazy-loaders'

export class RuntimeClient {
  readonly userDataPath: string
  private readonly remoteSelected: boolean
  readonly environmentSelector: string | null
  private readonly originalArgs: readonly string[] | undefined
  private orchestrationContractCheck: Promise<OrchestrationContractProbe> | null = null
  // The host records the launched agent in the caller's chat; older hosts ignore the evidence.
  private readonly requestEvidence = new OrchestrationRequestEvidence(process.env)
  private readonly runtimeSourceFence: RuntimeSourceFence
  private readonly restartWait: RuntimeRestartWait

  constructor(
    userDataPath = getDefaultUserDataPath(),
    private readonly requestTimeoutMs = 60_000,
    remotePairingCode = process.env.ORCA_PAIRING_CODE ?? process.env.ORCA_REMOTE_PAIRING ?? null,
    environmentSelector = process.env.ORCA_ENVIRONMENT ?? null,
    private readonly cliExecutable = resolveOrchestrationCliExecutable(),
    originalArgs?: readonly string[]
  ) {
    this.userDataPath = userDataPath
    this.environmentSelector = environmentSelector
    this.originalArgs = originalArgs ? [...originalArgs] : undefined
    this.remoteSelected = Boolean(remotePairingCode || environmentSelector)
    this.runtimeSourceFence = createRuntimeSourceFence(process.env, userDataPath, requestTimeoutMs)
    this.restartWait = new RuntimeRestartWait(userDataPath)
  }

  private assertLocal(): void {
    if (this.remoteSelected) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Paired Yueban IDE hosts are unavailable on this desktop.'
      )
    }
  }

  get isRemote(): boolean {
    return this.remoteSelected
  }

  async call<TResult>(
    method: string,
    params?: unknown,
    options?: RuntimeCallOptions
  ): Promise<RuntimeRpcSuccess<TResult>> {
    this.assertLocal()
    const effectiveTimeoutMs =
      options?.timeoutMs ?? resolveRuntimeMethodTimeoutMs(method, params, this.requestTimeoutMs)
    const orchestrationMutation = isOrchestrationMutation(method, params)
    const terminalPromptMutation = isTerminalPromptMutation(method, params)
    const legacyTerminalPrompt = options?.legacyTerminalPrompt === true && terminalPromptMutation
    const durableMutation = !legacyTerminalPrompt && isDurableMutation(method, params)
    const orchestrationRequestId = durableMutation
      ? (options?.orchestrationRequestId ?? randomUUID())
      : undefined
    const originalCommand = durableMutation
      ? buildOrchestrationRecoveryCommand(method, params, this.cliExecutable, this.originalArgs)
      : undefined
    const recover = (error: unknown, targetRuntimeId: string | null) => {
      if (legacyTerminalPrompt) {
        return attachLegacyTerminalPromptRecovery(error)
      }
      if (
        terminalPromptMutation &&
        options?.terminalPromptPreflight &&
        didAnotherRuntimeHandleTerminalPrompt(
          error,
          options.terminalPromptPreflight.runtimeId,
          targetRuntimeId
        )
      ) {
        return attachUnverifiedTerminalPromptRecovery(error)
      }
      return attachDurableMutationRecovery(error, orchestrationRequestId, originalCommand, method)
    }
    if (orchestrationMutation) {
      try {
        await this.ensureOrchestrationContractCompatible(effectiveTimeoutMs)
      } catch (error) {
        // A caller-chosen request id is the only rerun handle, so keep it when the probe fails first.
        throw options?.orchestrationRequestId
          ? attachMutationRecovery(error, orchestrationRequestId, originalCommand, true)
          : error
      }
    }
    const compatibilityEnvelope = this.requestEvidence.envelopeFor(method, {
      remote: this.remoteSelected,
      mutation: orchestrationMutation,
      requestId: orchestrationRequestId
    })
    const envelope = buildRuntimeRequestEnvelope(
      method,
      options,
      orchestrationRequestId,
      compatibilityEnvelope
    )
    const { metadata, response } = await sendLocalRuntimeRequest<TResult>({
      userDataPath: this.userDataPath,
      fence: this.runtimeSourceFence,
      restartWait: this.restartWait,
      method,
      params,
      timeoutMs: effectiveTimeoutMs,
      envelope,
      requestSelection: options?.requestSelection,
      pinnedRuntimeId: options?.preflightRuntimeId ?? options?.terminalPromptPreflight?.runtimeId,
      recover
    })
    if (response.ok === false) {
      throw recover(new RuntimeRpcFailureError(response), metadata.runtimeId ?? null)
    }
    return response
  }

  async getCliStatus(_options?: { probe?: true }): Promise<RuntimeRpcSuccess<CliStatusResult>> {
    this.assertLocal()
    return getCliStatus(this.userDataPath)
  }

  async getOfflineRuntimeAdmission(): Promise<OfflineRuntimeAdmission> {
    this.assertLocal()
    return getOfflineRuntimeAdmission(this.userDataPath)
  }

  async ensureOrchestrationContractCompatible(ms = 15_000): Promise<OrchestrationContractProbe> {
    if (!this.orchestrationContractCheck) {
      this.orchestrationContractCheck = this.checkOrchestrationContract(ms).catch((err) => {
        // Failed probes must be retried after transient outages.
        this.orchestrationContractCheck = null
        throw err
      })
    }
    return this.orchestrationContractCheck
  }

  private async checkOrchestrationContract(timeoutMs: number): Promise<OrchestrationContractProbe> {
    const response = await this.call<RuntimeStatus>('status.get', undefined, { timeoutMs })
    const capabilities = response.result.capabilities ?? []
    if (!capabilities.includes(ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY)) {
      throw new RuntimeClientError(
        'orchestration_migration_required',
        'The connected Yueban IDE runtime does not support the current orchestration contract. No effects were applied.',
        orchestrationMigrationData('runtime_capability_missing')
      )
    }
    return { capabilities, runtimeId: response._meta?.runtimeId }
  }

  async openOrca(timeoutMs = 15_000): Promise<RuntimeRpcSuccess<CliStatusResult>> {
    this.assertLocal()
    reenterPackagedElectron()
    return (await loadOpenLocalOrca())(
      () => this.getCliStatus(),
      (options) => this.call<{ requested: boolean }>('desktop.openWindowInBackground', {}, options),
      timeoutMs
    )
  }
}
