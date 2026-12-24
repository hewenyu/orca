export type BotRunWatchResult = {
  status: 'completed' | 'failed'
  outputSnapshot?: string | null
  error?: string | null
}

export async function deliverWatchedBotRun(): Promise<BotRunWatchResult> {
  return { status: 'failed', error: 'Bot automations are disabled in Sunshine.' }
}
