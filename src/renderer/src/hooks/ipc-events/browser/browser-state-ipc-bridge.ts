import { useAppStore } from '../../../store/index'

export function registerBrowserStateIpcBridge(
  unsubs: (() => void)[],
  _isRuntimeEnvironmentActive: () => boolean
): void {
  unsubs.push(
    window.api.ui.onFullscreenChanged((isFullScreen) => {
      useAppStore.getState().setIsFullScreen(isFullScreen)
    })
  )
}
