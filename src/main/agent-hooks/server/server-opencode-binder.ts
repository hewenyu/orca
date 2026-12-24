import { AgentHookServerPersistence } from './server-persistence'

export abstract class AgentHookServerOpenCodeBinder extends AgentHookServerPersistence {
  protected startOpenCodeBinderLoop(): void {}

  protected stopOpenCodeBinderLoop(): void {}

  protected kickOpenCodeBinder(): void {}

  protected async runOpenCodeBinderRoundOnce(): Promise<number> {
    return 0
  }
}
