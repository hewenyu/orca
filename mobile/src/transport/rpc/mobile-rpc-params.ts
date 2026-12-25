import type { z } from 'zod'
import type { RPC_PARAMS_BY_METHOD } from '../../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import type { RpcSendInput } from '../../../../src/shared/rpc-contract/rpc-send-params'
import type * as BotAvatar from '../../../../src/shared/rpc-contract/bot-avatar-params'
import type * as BotGroup from '../../../../src/shared/bots/bot-group'
import type * as BotOfferAnswers from '../../../../src/shared/bots/bot-offer-answers'
import type * as BotSharePhone from '../../../../src/shared/bots/bot-share-phone'
import type * as Bots from '../../../../src/shared/rpc-contract/bots-params'
import type * as BotsComposio from '../../../../src/shared/rpc-contract/bots-composio-params'
import type * as BotsConnectorSetup from '../../../../src/shared/rpc-contract/bots-connector-setup-params'
import type * as BotsImport from '../../../../src/shared/rpc-contract/bots-import-params'
import type * as BotsItems from '../../../../src/shared/rpc-contract/bots-items-params'
import type * as BotsLifecycle from '../../../../src/shared/rpc-contract/bots-lifecycle-params'
import type * as BotsLookAround from '../../../../src/shared/rpc-contract/bots-look-around-params'
import type * as BotsShare from '../../../../src/shared/rpc-contract/bots-share-params'
import type * as BotsTools from '../../../../src/shared/rpc-contract/bots-tools-params'
import type * as Browser from '../../../../src/shared/rpc-contract/browser/browser-params'
import type * as BrowserCore from '../../../../src/shared/rpc-contract/browser/browser-core-params'
import type * as BrowserExtras from '../../../../src/shared/rpc-contract/browser/browser-extras-params'
import type * as BrowserInteraction from '../../../../src/shared/rpc-contract/browser/browser-interaction-params'
import type * as BrowserScreencast from '../../../../src/shared/rpc-contract/browser/browser-screencast-params'
import type * as BrowserTabCreate from '../../../../src/shared/rpc-contract/browser/browser-tab-create-params'
import type * as Connector from '../../../../src/shared/rpc-contract/connectors/connector-params'
import type * as Google from '../../../../src/shared/rpc-contract/google-params'
import type * as GoogleSetup from '../../../../src/shared/rpc-contract/google-setup-params'
import type * as RpcParamPrimitives from '../../../../src/shared/rpc-contract/rpc-param-primitives'
import type * as Webhooks from '../../../../src/shared/rpc-contract/webhooks-params'

type RemoteOnlySchemas = {
  'bots.access.decide': typeof BotsLifecycle.BotAccessDecide
  'bots.access.list': null
  'bots.access.redeem': typeof BotsLifecycle.BotAccessRedeem
  'bots.activity': typeof Bots.BotActivityRead
  'bots.agentChoices': typeof BotsLifecycle.BotAgentChoices
  'bots.avatar.read': typeof BotAvatar.BotAvatarRead
  'bots.avatar.upload': typeof BotAvatar.BotAvatarUpload
  'bots.chat.open': typeof Bots.BotChat
  'bots.chat.reset': typeof Bots.BotChatReset
  'bots.chatTree': typeof Bots.BotChatTreeRead
  'bots.chats': typeof Bots.BotChats
  'bots.chats.open': typeof Bots.BotChatOpen
  'bots.chats.own': typeof Bots.BotChatsOwn
  'bots.chats.search': typeof Bots.BotChatSearch
  'bots.composio.add': typeof BotsComposio.ComposioBot
  'bots.composio.app': typeof BotsComposio.ComposioApp
  'bots.composio.apps': typeof BotsComposio.ComposioApps
  'bots.composio.cancelConnect': typeof BotsComposio.ComposioApp
  'bots.composio.connect': typeof BotsComposio.ComposioConnect
  'bots.composio.connections': typeof BotsComposio.ComposioBot
  'bots.composio.declineKey': typeof BotsComposio.ComposioKeyDeclined
  'bots.composio.disconnect': typeof BotsComposio.ComposioDisconnect
  'bots.composio.eventsByHand': typeof BotsComposio.ComposioEventsByHand
  'bots.composio.eventsStatus': typeof BotsComposio.ComposioEventsStatus
  'bots.composio.setKey': typeof BotsComposio.ComposioSetKey
  'bots.composio.setUpEvents': typeof BotsComposio.ComposioEventsSetUp
  'bots.composio.status': typeof BotsComposio.ComposioBot
  'bots.connect.cancel': typeof BotsConnectorSetup.ConnectorConnectCancel
  'bots.connect.redeem': typeof BotsConnectorSetup.ConnectorConnectRedeemParams
  'bots.connect.start': typeof BotsConnectorSetup.ConnectorConnectStart
  'bots.connect.wait': typeof BotsConnectorSetup.ConnectorConnectWait
  'bots.create': typeof BotsLifecycle.BotCreate
  'bots.delete': typeof BotsLifecycle.BotDelete
  'bots.github.setDefaultBot': typeof BotsConnectorSetup.BotGitHubDefaultBot
  'bots.github.state': null
  'bots.github.unlink': typeof BotsConnectorSetup.BotGitHubUnlink
  'bots.github.users': typeof BotsConnectorSetup.BotGitHubUsers
  'bots.googleSetup.answer': typeof GoogleSetup.GoogleSetupAnswer
  'bots.googleSetup.read': typeof GoogleSetup.GoogleSetupRead
  'bots.googleSetup.start': typeof GoogleSetup.GoogleSetupStart
  'bots.groups.create': typeof BotGroup.BotGroupCreate
  'bots.groups.delete': typeof BotGroup.BotGroupDelete
  'bots.groups.list': null
  'bots.groups.newThread': typeof BotGroup.BotGroupNewThread
  'bots.groups.read': typeof BotGroup.BotGroupRead
  'bots.groups.reorder': typeof BotGroup.BotGroupReorder
  'bots.groups.send': typeof BotGroup.BotGroupSend
  'bots.groups.stop': typeof BotGroup.BotGroupStop
  'bots.groups.turnRows': typeof BotGroup.BotGroupTurnRows
  'bots.groups.update': typeof BotGroup.BotGroupUpdate
  'bots.import.sources': typeof BotsImport.BotImportSources
  'bots.items.owner.comment': typeof BotsItems.BotItemsOwnerComment
  'bots.items.owner.list': typeof BotsItems.BotItemsOwnerList
  'bots.items.owner.mark': typeof BotsItems.BotItemsOwnerMark
  'bots.items.owner.opened': typeof BotsItems.BotItemsOwnerOpened
  'bots.items.owner.show': typeof BotsItems.BotItemsOwnerShow
  'bots.items.owner.snooze': typeof BotsItems.BotItemsOwnerSnooze
  'bots.items.owner.status': typeof BotsItems.BotItemsOwnerStatus
  'bots.kickoff.retry': typeof Bots.BotChat
  'bots.linear.members': typeof BotsConnectorSetup.BotLinearMembers
  'bots.linear.setDefaultBot': typeof BotsConnectorSetup.BotLinearDefaultBot
  'bots.linear.state': null
  'bots.linear.unlink': typeof BotsConnectorSetup.BotLinearWorkspace
  'bots.list': null
  'bots.lookAround.lookNow': typeof BotsLookAround.BotLookNow
  'bots.memory.edit': typeof Bots.BotMemoryEdit
  'bots.memory.forget': typeof Bots.BotMemoryForget
  'bots.memory.history': typeof Bots.BotChat
  'bots.memory.undo': typeof Bots.BotMemoryUndo
  'bots.offer.answer': typeof BotOfferAnswers.BotOfferAnswerParams
  'bots.request.outcome': typeof BotsLookAround.BotRequestOutcomeParams
  'bots.roster': typeof Bots.BotRoster
  'bots.sendRunAgain': typeof Bots.BotRunSendAgainParams
  'bots.session.start': typeof Bots.BotSessionStart
  'bots.share.prepare': typeof BotsShare.BotSharePrepare
  'bots.share.publish': typeof BotsShare.BotSharePublish
  'bots.share.review': typeof BotsShare.BotShareReviewParams
  'bots.share.status': typeof BotsShare.BotShareStatusParams
  'bots.share.stop': typeof BotsShare.BotShareStop
  'bots.share.view': typeof BotsShare.BotSharePartView
  'bots.skillProjects.scan': typeof BotsLifecycle.BotSkillProjectsScan
  'bots.slack.members': typeof BotsConnectorSetup.BotSlackMembers
  'bots.slack.remove': typeof BotsConnectorSetup.BotSlackBot
  'bots.slack.saveGrant': typeof BotsConnectorSetup.BotSlackGrant
  'bots.slack.setPostAs': typeof BotsConnectorSetup.BotSlackPostAs
  'bots.slack.setUpApp': typeof BotsConnectorSetup.BotSlackSetUp
  'bots.slack.state': typeof BotsConnectorSetup.BotSlackBot
  'bots.suggestions.dismiss': typeof BotsLookAround.BotSuggestionAct
  'bots.suggestions.start': typeof BotsLookAround.BotSuggestionAct
  'bots.takeOver': typeof Bots.BotTakeOverParams
  'bots.tidyUp.get': typeof BotsLookAround.BotTidyUpAct
  'bots.tidyUp.now': typeof BotsLookAround.BotTidyUpAct
  'bots.tidyUp.undo': typeof BotsLookAround.BotTidyUpUndo
  'bots.tools.add': typeof BotsTools.BotToolAdd
  'bots.tools.cancelProblems': typeof BotsTools.BotToolsList
  'bots.tools.connect': typeof BotsTools.BotToolTarget
  'bots.tools.context': typeof BotsTools.BotToolsList
  'bots.tools.details': typeof BotsTools.BotToolTarget
  'bots.tools.finishSignIn': typeof BotsTools.BotToolFinishSignIn
  'bots.tools.list': typeof BotsTools.BotToolsList
  'bots.tools.problems': typeof BotsTools.BotToolProblems
  'bots.tools.remove': typeof BotsTools.BotToolTarget
  'bots.tools.setHostMcpServers': typeof BotsTools.BotToolsSetHostMcpServers
  'bots.tools.signIn.cancel': typeof BotsTools.BotToolSignInFlow
  'bots.tools.signIn.finish': typeof BotsTools.BotToolSignInFinish
  'bots.tools.signIn.start': typeof BotsTools.BotToolSignInStart
  'bots.tools.signIn.wait': typeof BotsTools.BotToolSignInWait
  'bots.tools.signInStatus': typeof BotsTools.BotToolTarget
  'bots.tools.update': typeof BotsTools.BotToolUpdate
  'bots.upNext.seen': typeof BotsLookAround.BotUpNextSeen
  'bots.upNext.unseen': null
  'bots.update': typeof BotsLifecycle.BotUpdate
  'browser.back': typeof RpcParamPrimitives.ExpectUrlBrowserTarget
  'browser.certificate.proceed': typeof BrowserCore.CertificateProceed
  'browser.dialogAccept': typeof Browser.DialogAccept
  'browser.dialogDismiss': typeof RpcParamPrimitives.ExpectUrlBrowserTarget
  'browser.forward': typeof RpcParamPrimitives.ExpectUrlBrowserTarget
  'browser.goto': typeof BrowserInteraction.Goto
  'browser.keyboardInsertText': typeof BrowserInteraction.KeyboardInsert
  'browser.keypress': typeof BrowserInteraction.Keypress
  'browser.mouseClick': typeof BrowserExtras.MouseClick
  'browser.mouseDown': typeof Browser.MouseButton
  'browser.mouseMove': typeof Browser.MouseXY
  'browser.mouseUp': typeof Browser.MouseButton
  'browser.mouseWheel': typeof Browser.MouseWheel
  'browser.pagePromptAnswer': typeof BrowserScreencast.PagePromptAnswer
  'browser.profileList': null
  'browser.reload': typeof BrowserCore.Reload
  'browser.screencast': typeof BrowserScreencast.Screencast
  'browser.screencast.ack': typeof BrowserScreencast.ScreencastAck
  'browser.screencast.unsubscribe': typeof BrowserScreencast.ScreencastUnsubscribe
  'browser.stop': typeof RpcParamPrimitives.BrowserTarget
  'browser.tabCreate': typeof BrowserTabCreate.BrowserTabCreateParams
  'connector.slackMirror.post': typeof Connector.ConnectorSlackMirrorPost
  'connector.slackMirror.set': typeof Connector.ConnectorSlackMirrorSet
  'connector.slackMirror.status': typeof Connector.ConnectorSlackMirrorStatus
  'google.bot.set': typeof Google.GoogleBotAccessSetParams
  'google.client.export': typeof Google.GoogleClientExportParams
  'google.client.import': typeof Google.GoogleClientImportParams
  'google.default.set': typeof Google.GoogleDefaultSetParams
  'google.disconnect': typeof Google.GoogleDisconnectParams
  'google.finishSignIn': typeof Google.GoogleFinishSignInParams
  'google.signIn.cancel': typeof Google.GoogleSignInFlowParams
  'google.signIn.start': typeof Google.GoogleSignInStartParams
  'google.signIn.wait': typeof Google.GoogleSignInWaitParams
  'google.status': typeof Google.GoogleStatusParams
  'sharedBots.phone.accept': typeof BotSharePhone.SharedBotsPhoneAnswerParams
  'sharedBots.phone.list': null
  'sharedBots.phone.provision': typeof BotSharePhone.SharedBotsPhoneProvisionParams
  'webhooks.calls': typeof Webhooks.WebhookCalls
  'webhooks.card': typeof Webhooks.WebhookCard
  'webhooks.delete': typeof Webhooks.WebhookDelete
  'webhooks.list': typeof Webhooks.WebhooksList
  'webhooks.pause': typeof Webhooks.WebhookPause
  'webhooks.reveal': typeof Webhooks.WebhookReveal
  'webhooks.rotate': typeof Webhooks.WebhookRotate
  'webhooks.sample': typeof Webhooks.WebhookSample
  'webhooks.secret': typeof Webhooks.WebhookSecret
}

type Schemas = typeof RPC_PARAMS_BY_METHOD &
  Omit<RemoteOnlySchemas, keyof typeof RPC_PARAMS_BY_METHOD>
export type RpcMethodName = keyof Schemas
export type RpcParams<Method extends RpcMethodName> = Schemas[Method] extends z.ZodType
  ? z.output<Schemas[Method]>
  : void
export type RpcSendParams<Method extends RpcMethodName> = Schemas[Method] extends z.ZodType
  ? RpcSendInput<Schemas[Method]>
  : void
