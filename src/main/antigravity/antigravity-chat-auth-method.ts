import { AntigravityChatAuthConfigSchema } from '../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import { assertAntigravityChatAuthPublished } from './antigravity-chat-auth-publication'

// Only interpret persisted metadata to avoid reopening a conversation on another backend.
export function savedChatAuthMethod(value: unknown): string | null {
  try {
    assertAntigravityChatAuthPublished(value)
  } catch {
    return null
  }
  const parsed = AntigravityChatAuthConfigSchema.safeParse(
    value === undefined ? { method: 'oauth-personal' } : value
  )
  return parsed.success ? parsed.data.method : null
}

export function savedChatAuthOverridesAgyHost(
  value: unknown
): value is
  | { method: 'gemini-api-key' }
  | { method: 'agent-platform'; gcpProject?: string; gcpLocation?: string } {
  const method = savedChatAuthMethod(value)
  return method === 'gemini-api-key' || method === 'agent-platform'
}
