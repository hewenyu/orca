import type { App } from 'electron'
import { PERSONAL_BRAND } from '../../../shared/app-lifecycle/identity/personal-brand'

/**
 * Registers the fork's URL scheme with Windows, which NSIS installs leave unregistered; macOS reads
 * it from Info.plist and Linux packages from the desktop entry. Only packaged desktop launches
 * register, so dev, test and serve runs never take over the machine's handler.
 */
export function registerOrcaProtocolClient(
  app: Pick<App, 'isPackaged' | 'isDefaultProtocolClient' | 'setAsDefaultProtocolClient'>,
  options: { platform: NodeJS.Platform; desktopLaunch: boolean }
): boolean {
  if (options.platform !== 'win32' || !app.isPackaged || !options.desktopLaunch) {
    return false
  }
  const scheme = PERSONAL_BRAND.protocolScheme
  if (app.isDefaultProtocolClient(scheme)) {
    return false
  }
  try {
    return app.setAsDefaultProtocolClient(scheme)
  } catch (error) {
    console.warn(`[protocol] Failed to register ${scheme}:// links:`, error)
    return false
  }
}
