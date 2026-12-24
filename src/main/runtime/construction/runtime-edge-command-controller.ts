import type { RuntimeTerminalDriverState } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeEmulatorCommands } from '../emulator/runtime-emulator-commands'
import { EmulatorViewers } from '../emulator/emulator-viewers'
import type { RuntimeJiraCommands } from '../integrations/jira/runtime-jira-commands'
import {
  bindLazyAsyncMethods,
  EMULATOR_COMMAND_NAMES,
  JIRA_ASYNC_COMMAND_NAMES
} from './lazy-edge-command-bindings'

type PublicMethods<T> = Pick<T, keyof T>
type ViewedEmulatorCommand = 'emulatorAttach' | 'emulatorShutdown' | 'emulatorKill'

export type RuntimeEdgeCommandSurface = PublicMethods<RuntimeJiraCommands> &
  Omit<PublicMethods<RuntimeEmulatorCommands>, ViewedEmulatorCommand> &
  Pick<EmulatorViewers, ViewedEmulatorCommand>

type EmulatorHost = ConstructorParameters<typeof RuntimeEmulatorCommands>[0]

export class RuntimeEdgeCommandController {
  private jiraInstance: RuntimeJiraCommands | null = null
  private jiraPromise: Promise<RuntimeJiraCommands> | null = null
  private readonly jiraHost: ConstructorParameters<typeof RuntimeJiraCommands>[0]
  private emulatorInstance: RuntimeEmulatorCommands | null = null
  private emulatorPromise: Promise<RuntimeEmulatorCommands> | null = null
  private readonly emulatorHost: EmulatorHost
  private readonly emulatorViewers: EmulatorViewers
  readonly surface: RuntimeEdgeCommandSurface

  constructor(args: {
    jiraHost: ConstructorParameters<typeof RuntimeJiraCommands>[0]
    emulatorHost: EmulatorHost
  }) {
    this.jiraHost = args.jiraHost
    this.emulatorHost = args.emulatorHost
    this.emulatorViewers = new EmulatorViewers(args.emulatorHost, () => this.loadEmulator())
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the bound name lists are checked against the classes above; spreading loses their key types.
    this.surface = {
      ...bindLazyAsyncMethods(() => this.loadJira(), JIRA_ASYNC_COMMAND_NAMES),
      jiraCancelGenerateIssueSummary: (cancelArgs, owner) =>
        this.jiraInstance
          ? this.jiraInstance.jiraCancelGenerateIssueSummary(cancelArgs, owner)
          : { ok: true },
      ...bindLazyAsyncMethods(() => this.loadEmulator(), EMULATOR_COMMAND_NAMES),
      emulatorAttach: this.emulatorViewers.emulatorAttach.bind(this.emulatorViewers),
      emulatorShutdown: this.emulatorViewers.emulatorShutdown.bind(this.emulatorViewers),
      emulatorKill: this.emulatorViewers.emulatorKill.bind(this.emulatorViewers)
    } as RuntimeEdgeCommandSurface
  }

  private loadJira(): Promise<RuntimeJiraCommands> {
    if (this.jiraInstance) {
      return Promise.resolve(this.jiraInstance)
    }
    if (!this.jiraPromise) {
      this.jiraPromise = import('../integrations/jira/runtime-jira-commands')
        .then(({ RuntimeJiraCommands }) => {
          this.jiraInstance = new RuntimeJiraCommands(this.jiraHost)
          return this.jiraInstance
        })
        .catch((error: unknown) => {
          this.jiraPromise = null
          throw error
        })
    }
    return this.jiraPromise
  }

  private loadEmulator(): Promise<RuntimeEmulatorCommands> {
    if (this.emulatorInstance) {
      return Promise.resolve(this.emulatorInstance)
    }
    if (!this.emulatorPromise) {
      this.emulatorPromise = Promise.all([
        import('../emulator/runtime-emulator-commands'),
        this.emulatorHost.ensureEmulatorBridge?.() ?? Promise.resolve(null)
      ])
        .then(([{ RuntimeEmulatorCommands }]) => {
          this.emulatorInstance = new RuntimeEmulatorCommands(this.emulatorHost)
          return this.emulatorInstance
        })
        .catch((error: unknown) => {
          this.emulatorPromise = null
          throw error
        })
    }
    return this.emulatorPromise
  }

  cancelScreencast(_browserPageId: string): void {}

  publishBrowserDriver(_browserPageId: string, _driver: RuntimeTerminalDriverState): void {}

  emulatorPortsWatchedBy(device: string): ReadonlySet<number> {
    return this.emulatorViewers.portsWatchedBy(device)
  }

  getBrowserRemoteViewerPages(): string[] {
    return []
  }
}
