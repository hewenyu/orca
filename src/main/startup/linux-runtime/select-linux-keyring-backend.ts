import { app } from 'electron'
import { PERSONAL_PHASE1_SURFACES } from '../../../shared/personal/phase1-surface-policy'
import { resolveLinuxPasswordStore } from './linux-keyring-backend-selection'
import { probeSecretServiceCollection } from './linux-secret-service-probe'

/** Select OS keyring behavior before ready/safeStorage fixes os_crypt config (#21827). */
export function selectLinuxKeyringBackend(
  log: (message: string) => void = (message) => console.log(message)
): void {
  if (!PERSONAL_PHASE1_SURFACES.osKeychainIntegration) {
    if (process.platform === 'darwin') {
      app.commandLine.appendSwitch('use-mock-keychain')
      return
    }
    if (
      process.platform === 'linux' &&
      !app.commandLine.hasSwitch('password-store') &&
      !process.argv.some((argument) => argument.startsWith('--password-store'))
    ) {
      app.commandLine.appendSwitch('password-store', 'basic')
    }
    return
  }
  if (process.platform !== 'linux') {
    return
  }
  const decision = resolveLinuxPasswordStore({
    env: process.env,
    passwordStoreAlreadySelected:
      app.commandLine.hasSwitch('password-store') ||
      process.argv.some((argument) => argument.startsWith('--password-store')),
    probeCollection: probeSecretServiceCollection
  })
  if (!decision.store) {
    return
  }
  app.commandLine.appendSwitch('password-store', decision.store)
  // Log actual backend changes only; ordinary no-op launches would add noise.
  log(`[secrets] selected --password-store=${decision.store}: ${decision.reason}`)
}
