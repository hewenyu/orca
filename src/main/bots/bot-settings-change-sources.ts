import { onBotToolSignInChanged } from './bot-tool-sign-in-changed'
import { onBotToolCredentialEnded } from './bot-tool-credential-ended'

export function watchBotSettingsChangeSources(changed: () => void): (() => void)[] {
  return [onBotToolSignInChanged(() => changed()), onBotToolCredentialEnded(changed)]
}
