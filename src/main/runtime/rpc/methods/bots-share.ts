// Sharing a bot by link: build the candidate, publish it, move or stop the bot's one link.
import type { Bot } from '../../../../shared/bot-types'
import {
  BotSharePartView,
  BotSharePublish,
  BotSharePrepare,
  BotShareStatusParams,
  BotShareStop
} from '../../../../shared/rpc-contract/bots-share-params'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import {
  orcaCloudAccountDisabledMessage,
  PERSONAL_PHASE1_SURFACES,
  PHASE1_STRIPPED_SURFACE_CODE
} from '../../../../shared/personal/phase1-surface-policy'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'

export const BOT_SHARE_UNKNOWN_CALLER = 'Share a bot from Orca or its `orca` CLI.'

/** Anyone who can reach the bot through Orca (a window, a paired device, or an agent's `orca` CLI,
 *  here or over a pairing) can already read and paste its files, so all of them may share; only a
 *  client with no proven identity is refused. */
export function assertTrustedCaller(context: RpcContext): void {
  if (!PERSONAL_PHASE1_SURFACES.orcaCloudAccount) {
    throw new OrchestrationError(PHASE1_STRIPPED_SURFACE_CODE, orcaCloudAccountDisabledMessage(), {
      retryable: false
    })
  }
  context.runtime.bots.assertEnabled()
  if (!context.caller) {
    throw new InvalidArgumentError(BOT_SHARE_UNKNOWN_CALLER)
  }
}

function authorizedBot(context: RpcContext, botId: string): Bot {
  assertTrustedCaller(context)
  return botOf(context.runtime, botId)
}

function botOf(runtime: OrcaRuntimeService, botId: string): Bot {
  const bot = runtime.bots.list().find((entry) => entry.id === botId)
  if (!bot) {
    throw new InvalidArgumentError('No such bot.')
  }
  return bot
}

export const BOT_SHARE_METHODS = [
  defineMethod({
    name: 'bots.share.prepare',
    permission: 'workspace',
    share: 'not-shared',
    params: BotSharePrepare,
    handler: async (
      { botId, setupNote, last, localOnly, skillsSession, reuseSkills, ...selection },
      context
    ) => {
      const bot = authorizedBot(context, botId)
      return (await context.runtime.botShares()).prepare(bot, selection, {
        setupNote,
        last,
        localOnly,
        session: skillsSession,
        reuseSkills
      })
    }
  }),
  defineMethod({
    name: 'bots.share.publish',
    permission: 'workspace',
    share: 'not-shared',
    params: BotSharePublish,
    handler: async ({ botId, candidateId, setupNote = '', link }, context) => {
      const bot = authorizedBot(context, botId)
      const shares = await context.runtime.botShares()
      return link
        ? shares.update(bot, candidateId, setupNote, link)
        : shares.publish(bot, candidateId, setupNote)
    }
  }),
  defineMethod({
    name: 'bots.share.view',
    permission: 'workspace',
    share: 'not-shared',
    params: BotSharePartView,
    handler: async ({ botId, candidateId, part }, context) => {
      const bot = authorizedBot(context, botId)
      return {
        files: await (await context.runtime.botShares()).view(bot, candidateId, part)
      }
    }
  }),
  defineMethod({
    name: 'bots.share.stop',
    permission: 'workspace',
    share: 'not-shared',
    params: BotShareStop,
    handler: async ({ shareId, botId }, context) => {
      assertTrustedCaller(context)
      return (await context.runtime.botShares()).stop(shareId, botId)
    }
  }),
  defineMethod({
    name: 'bots.share.status',
    permission: 'workspace',
    share: 'not-shared',
    params: BotShareStatusParams,
    // Every live bot link the owner has; botShareStatusOf reads one bot's from it.
    handler: async ({ botId }, context) => {
      assertTrustedCaller(context)
      return (await context.runtime.botShares()).list(context.runtime.bots.list(), botId)
    }
  })
]
