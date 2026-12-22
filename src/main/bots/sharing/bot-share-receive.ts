import { planBotFromPackage, type BotPackagePlan } from '../../../shared/bots/bot-package'
import { BOT_SHARE_MEMORY_INDEX } from '../../../shared/bots/bot-share-received'
import type { BotRecipientContent } from './bot-share-recipient'

/** A new home's received files exactly as reviewed, each where the plan puts it for the recipient's
 *  agent, over the starters its home was made with. */
export function recipientFiles(
  recipient: BotRecipientContent,
  plan: BotPackagePlan
): { to: string; text: string }[] {
  const memory = { from: BOT_SHARE_MEMORY_INDEX, to: BOT_SHARE_MEMORY_INDEX }
  return [...plan.files, memory].flatMap((file) => {
    const text = recipient.files.find((entry) => entry.path === file.from)?.text
    return text === undefined ? [] : [{ to: file.to, text }]
  })
}

/** The plan for a recipient's choices, over the reviewed files: the archive's are never read again. */
export function recipientPlan(
  recipient: BotRecipientContent,
  choice: Parameters<typeof planBotFromPackage>[2]
): BotPackagePlan {
  const inventory = recipient.files
    .filter((file) => file.path !== BOT_SHARE_MEMORY_INDEX)
    .map((file) => ({ path: file.path, executable: false }))
  return planBotFromPackage(recipient.bot, inventory, choice)
}
