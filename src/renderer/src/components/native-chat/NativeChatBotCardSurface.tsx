import type {
  NativeChatBlockBotCardKind,
  NativeChatBotCardValues,
  NativeChatMessageBotCard
} from '../../../../shared/native-chat/bot-cards/native-chat-bot-card-kind'
import { NativeChatBotRequestCard } from './NativeChatBotRequestCard'
import { NativeChatImportDoneCard } from './NativeChatImportDoneCard'
import { NativeChatImportPlanCard } from './NativeChatImportPlanCard'
import { NativeChatMemoryUpdatedRow } from './NativeChatMemoryUpdatedRow'
import { NativeChatSentSessionRequest } from './messages/events/NativeChatSentSessionRequest'

export type NativeChatBotCardContext = {
  messageId: string
  timestamp: number | null
  /** The host's line, for a bot this window doesn't list. */
  fallback: string
}

export type NativeChatBlockBotCard = {
  [K in NativeChatBlockBotCardKind]: { kind: K; value: NativeChatBotCardValues[K] }
}[NativeChatBlockBotCardKind]

const DESKTOP_BOT_CARDS: {
  [K in NativeChatBlockBotCardKind]: (
    card: NativeChatBotCardValues[K],
    context: NativeChatBotCardContext
  ) => React.JSX.Element
} = {
  memoryUpdated: (note) => <NativeChatMemoryUpdatedRow note={note} />,
  connectorOffer: (_offer, { fallback }) => <>{fallback}</>,
  importPlan: (plan, { messageId }) => (
    <NativeChatImportPlanCard plan={plan} messageId={messageId} />
  ),
  importDone: (done) => <NativeChatImportDoneCard done={done} />,
  botRequest: (card, { messageId, timestamp, fallback }) => (
    <NativeChatBotRequestCard
      card={card}
      cardId={messageId}
      timestamp={timestamp}
      fallback={fallback}
    />
  ),
  sentSessionRequest: (card, { timestamp }) => (
    <NativeChatSentSessionRequest card={card} timestamp={timestamp} />
  ),
  googleSetup: (_card, { fallback }) => <>{fallback}</>,
  composioSetup: (_card, { fallback }) => <>{fallback}</>,
  createOffer: (_card, { fallback }) => <>{fallback}</>
}

function drawCard<K extends NativeChatBlockBotCardKind>(
  card: { kind: K; value: NativeChatBotCardValues[K] },
  context: NativeChatBotCardContext
): React.JSX.Element {
  const draw: (
    value: NativeChatBotCardValues[K],
    context: NativeChatBotCardContext
  ) => React.JSX.Element = DESKTOP_BOT_CARDS[card.kind]
  return draw(card.value, context)
}

export function NativeChatBotBlockCardSurface({
  card,
  context
}: {
  card: NativeChatBlockBotCard
  context: NativeChatBotCardContext
}): React.JSX.Element {
  return drawCard(card, context)
}

// Older conversations may contain connector receipts. They have no local action.
export function NativeChatMessageBotCardSurface(_props: {
  card: NativeChatMessageBotCard
  timestamp: number | null
}): null {
  return null
}
