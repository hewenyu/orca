// Read-only type boundary for historical connector conversations. No transport is created here.
import type { z } from 'zod'
import type { ConnectorCloudStatus } from '../../shared/bots/connector-cloud-status'
import type { ConnectorConversation } from '../../shared/connectors/connector-cloud-contract'
import type { ConnectorResult } from './connector-cloud-request'
import type { ConnectorPollClient } from './connector-poll-client'
import type { ConnectorCallOptions } from './connector-transport'
import type { ConnectorRefResolver } from './connector-ref-resolution'
import type { ConnectorBotListFacts } from './connector-bot-list-facts'

export type ConnectorCloud = {
  hasActiveHello(): boolean
  needsSignIn(): boolean
  isIdle(): boolean
  readShares<TSchema extends z.ZodType>(
    path: string,
    schema: TSchema,
    options?: { timeoutMs?: number; signal?: AbortSignal }
  ): Promise<ConnectorResult<z.infer<TSchema>>>
  signedInAccount(): string | null
  knownAccount(): string | null
  withConnection<T>(run: () => Promise<T>, options?: { temporary?: boolean }): Promise<T>
  botListFacts(): ConnectorBotListFacts
  status(): ConnectorCloudStatus
  call<TSchema extends z.ZodType>(
    path: string,
    body: unknown,
    schema: TSchema,
    options?: ConnectorCallOptions
  ): Promise<ConnectorResult<z.infer<TSchema>>>
  cloudFeatures(): ReadonlySet<string> | null
  orcaAccountName(): string
  takesThreadReplies(): boolean
  refResolver(): ConnectorRefResolver | null
  repliesFilled(): void
  turnEndPending(conversation: ConnectorConversation, turnId: number): boolean
  replyOrTurnEndPending(conversation: { source: string; externalId: string }): boolean
  setAsideReplyIds(): readonly string[]
  reply(
    ...args: Parameters<ConnectorPollClient['reply']>
  ): ReturnType<ConnectorPollClient['reply']> | null
  postAsBot(
    ...args: Parameters<ConnectorPollClient['postAsBot']>
  ): ReturnType<ConnectorPollClient['postAsBot']> | null
}
