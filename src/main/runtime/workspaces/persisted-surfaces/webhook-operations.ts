import { OrcaRuntimeWithOrchestrationDatabaseBinding } from './orchestration-database-binding'

export abstract class OrcaRuntimeWithWebhookOperations extends OrcaRuntimeWithOrchestrationDatabaseBinding {
  abstract servesWithoutWindow: () => boolean

  getWebhooks(): null {
    return null
  }

  setWebhooks(_webhooks: unknown): void {}
}
