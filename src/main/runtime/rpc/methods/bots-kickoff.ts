import { BotChat } from '../../../../shared/rpc-contract/bots-params'
import type { Bot } from '../../../../shared/bot-types'
import { botFirstKickoff } from '../../../../shared/bots/bot-import'
import { releaseReplacedHomes } from '../../../bots/bot-home-chat-name'
import { retryBotKickoff } from '../../../bots/bot-kickoff-retry'
import { BotSessionRefusedError } from '../../../bots/bot-session-refused-error'
import { requireStructuredHost, runtimeBotChats } from '../../../bots/bot-chat-session'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { SHARE_BY_BOT } from '../../../../shared/bots/bot-share-rpc-methods'
import { botShareScopeOf } from '../../../bots/team-share/bot-share-chats'
import { callerHomeOf } from './bots-caller-home'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import { resolveLayer2WorkerCallerDispatch } from './orchestration/two-layer-caller-guard'
import {
  botsDisabledMessage,
  PERSONAL_PHASE1_SURFACES
} from '../../../../shared/personal/phase1-surface-policy'
import { disableRpcMethods } from './phase1-disabled-rpc-methods'
import {
  NESTED_WORKER_DEPTH_EXCEEDED_CODE,
  NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS,
  STRICT_TWO_LAYER_MAX_DEPTH,
  nestedWorkerDepthExceededMessage
} from '../../../../shared/orchestration/workers/nested-worker-depth'

function assertNotLayer2WorkerBotKickoffCaller(context: RpcContext): void {
  if (PERSONAL_PHASE1_SURFACES.nestedLayer3Orchestration) {
    return
  }
  const workerDispatch = resolveLayer2WorkerCallerDispatch(context)
  if (workerDispatch) {
    throw new OrchestrationError(
      NESTED_WORKER_DEPTH_EXCEEDED_CODE,
      nestedWorkerDepthExceededMessage(workerDispatch.depth + 1, STRICT_TWO_LAYER_MAX_DEPTH),
      { effectsApplied: false, nextSteps: [...NESTED_WORKER_DEPTH_EXCEEDED_NEXT_STEPS] }
    )
  }
}

/** A kickoff retry reads each send's fingerprint first, and the chat from its start only once that
 *  shows Orca's kickoff (and, on Try again, the owner's sends to check none reached the agent).
 *  Naming every send keeps a refused one that left no row. */
function kickoffReads(runtime: RpcContext['runtime']) {
  const reads = async (id: string) => (await requireStructuredHost(runtime)).journalReads(id)
  return {
    fingerprints: async (id: string) => (await reads(id)).sendFingerprints(),
    snapshot: async (id: string, sends: readonly string[]) =>
      (
        await (
          await reads(id)
        ).operationWindow({
          afterSequence: 0,
          operationIds: sends,
          withoutToolOutput: true
        })
      ).snapshot
  }
}

export async function sendOfferKickoff(runtime: RpcContext['runtime'], bot: Bot) {
  if (!bot.firstRun) {
    return
  }
  runtime.bots.assertEnabled()
  if (bot.chatSessionId && (await kickoffReads(runtime).fingerprints(bot.chatSessionId)).length) {
    return
  }
  const { outcome } = await runtimeBotChats(runtime).sendToChat(
    bot.id,
    'owner',
    botFirstKickoff(bot),
    'bot-created'
  )
  if (outcome.kind === 'refused') {
    throw new BotSessionRefusedError(bot.agent, outcome.refusal)
  }
}

const RAW_BOT_KICKOFF_METHODS = [
  defineMethod({
    name: 'bots.chat.open',
    permission: 'workspace',
    share: SHARE_BY_BOT,
    params: BotChat,
    handler: async (params, context) => {
      assertNotLayer2WorkerBotKickoffCaller(context)
      const { runtime } = context
      runtime.bots.assertEnabled()
      const of = callerHomeOf(botShareScopeOf(context))
      const chats = runtimeBotChats(runtime)
      const current = () => runtime.bots.list().find((entry) => entry.id === params.botId)
      // Under the Home's lock, a Home replaced before replaced Homes were renamed is renamed too.
      const sessionId = await chats.withChat(params.botId, of, async (id) => {
        const opened = current()
        if (opened) {
          await releaseReplacedHomes(await requireStructuredHost(runtime), opened)
        }
        return id
      })
      // The bot's page opens this, at launch too: a kickoff that ended silent gets its one retry.
      const bot = current()
      if (bot && of === 'owner') {
        void retryBotKickoff(bot, {
          ...kickoffReads(runtime),
          send: (botId) => chats.sendToChat(botId, 'owner', botFirstKickoff(bot), 'bot-created')
        }).catch((error: unknown) => console.warn('[bots] first-run kickoff retry failed:', error))
      }
      return { sessionId }
    }
  }),
  defineMethod({
    name: 'bots.kickoff.retry',
    permission: 'workspace',
    share: 'not-shared',
    params: BotChat,
    // A new bot's Try again: its first turn ended without a word.
    handler: async (params, context) => {
      assertNotLayer2WorkerBotKickoffCaller(context)
      const { runtime } = context
      runtime.bots.assertEnabled()
      const bot = runtime.bots.list().find((entry) => entry.id === params.botId)
      if (!bot) {
        throw new InvalidArgumentError('bot_not_found')
      }
      const chats = runtimeBotChats(runtime)
      const retried = await retryBotKickoff(
        bot,
        {
          ...kickoffReads(runtime),
          send: (botId) => chats.sendToChat(botId, 'owner', botFirstKickoff(bot), 'bot-created')
        },
        true
      )
      return { retried }
    }
  })
]

export const BOT_KICKOFF_METHODS = PERSONAL_PHASE1_SURFACES.bots
  ? RAW_BOT_KICKOFF_METHODS
  : disableRpcMethods(RAW_BOT_KICKOFF_METHODS, botsDisabledMessage())
