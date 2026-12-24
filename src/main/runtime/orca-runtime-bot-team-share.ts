import type { BotShareDevicesLike } from './session-tabs/person/person-session-tab-publication'
import { OrcaRuntimeWithLinearCommands } from './integrations/linear/linear-commands'

export type BotShareDevices = BotShareDevicesLike & {
  revokeBot?: (botId: string) => Promise<void> | void
}

export abstract class OrcaRuntimeWithBotTeamShare extends OrcaRuntimeWithLinearCommands {
  override botShareDevices: BotShareDevices | null = null

  private readonly shareHostKeyListeners = new Set<() => void>()

  onBotShareHostKeyReady(listener: () => void): () => void {
    this.shareHostKeyListeners.add(listener)
    return () => this.shareHostKeyListeners.delete(listener)
  }

  notifyBotShareHostKeyReady(): void {
    for (const listener of this.shareHostKeyListeners) {
      listener()
    }
  }

  abstract endUnsharedTeammateWorkspaces(opts?: { inventory?: boolean }): Promise<void>

  protected async forgetSharedBot(_botId: string): Promise<void> {
    await this.endUnsharedTeammateWorkspaces()
  }

  botCloudAuth: unknown = null
}
