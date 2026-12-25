import { Storage, signal, effect, cleanup, untracked } from 'nsh'
import {
  checkForUpdate,
  downloadUpdate,
  installOnQuit,
  runningPackage,
  shellInfo,
  type AppUpdate
} from 'nsh/updater'
import { activeLanguage, tr } from '../i18n/language'
import { openPage } from '../inspector/external'
import type { preferences } from '../shell/preferences'
import { errorText } from '../shell/catalog'
import { appBuild } from '../ui/build.generated'

const day = 86400000
const seenKey = 'desktop.releaseSeen.v1'
export function updates(prefs: ReturnType<typeof preferences>, notify: (message: string) => void) {
  const version = runningPackage()?.version ?? shellInfo().version
  const label = `${appBuild.name} ${version ?? appBuild.version}`
  const busy = signal(false)
  const message = signal('')
  const offered = signal<AppUpdate>()
  const scheduled = signal(false)
  const device = prefs.device
  let closed = false

  async function prepare(update: AppUpdate, automatic: boolean) {
    if (!update.canInstall) {
      return openPage(update.url)
    }
    message.set(tr('Downloading…'))
    await downloadUpdate(({ received, total }) => {
      if (total) {
        message.set(
          tr('Downloading... {{percent}}%', {
            percent: Math.min(100, Math.floor((received * 100) / total))
          })
        )
      }
    })
    if (closed || (automatic && device.choice('updates') !== 'install')) {
      return
    }
    await installOnQuit()
    offered.set(undefined)
    scheduled.set(true)
    message.set(tr('Update will be installed when you quit.'))
    if (automatic) {
      notify(message())
    }
  }
  async function install() {
    const update = offered()
    if (!update || busy()) {
      return
    }
    busy.set(true)
    try {
      await prepare(update, false)
    } catch (error) {
      message.set(errorText(error))
    } finally {
      busy.set(false)
    }
  }
  async function check(manual: boolean) {
    if (busy() || scheduled() || closed) {
      return
    }
    if (!version || !appBuild.updater) {
      if (manual) {
        message.set(tr('Updates are unavailable in this build.'))
      }
      return
    }
    busy.set(true)
    offered.set(undefined)
    message.set(tr('Checking for updates…'))
    try {
      const update = await checkForUpdate({ locale: activeLanguage() })
      if (closed) {
        return
      }
      if (!update) {
        message.set(tr('You’re up to date.'))
        return
      }
      const known = await Storage.getItem(seenKey)
      const age = known?.startsWith(`${update.version}@`) ? Number(known.split('@')[1]) : 0
      const now = Date.now()
      const since = age > 0 && age <= now ? age : now
      if (!age || since !== age) {
        await Storage.setItem(seenKey, `${update.version}@${since}`)
      }
      const mode = device.choice('updates')
      if (
        closed ||
        (!manual && (mode === 'off' || now - since < device.size('updateDelay') * day))
      ) {
        message.set('')
        return
      }
      offered.set(update)
      message.set(`${tr('Update available')} · ${update.version}`)
      if (!manual) {
        if (mode === 'install' && update.canInstall) {
          await prepare(update, true)
        } else {
          notify(message())
        }
      }
    } catch (error) {
      message.set(errorText(error))
    } finally {
      busy.set(false)
    }
  }
  effect(() => {
    if (!prefs.loaded() || !version || !appBuild.updater || device.choice('updates') === 'off') {
      return
    }
    const tick = () => untracked(() => void check(false))
    tick()
    const timer = setInterval(tick, day / 4)
    cleanup(() => clearInterval(timer))
  })
  cleanup(() => {
    closed = true
  })
  return { label, offered, busy, scheduled, message, check, install }
}
