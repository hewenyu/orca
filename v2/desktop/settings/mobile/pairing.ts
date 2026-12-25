import { cleanup, signal, computed } from 'nsh'
import { network, addresses, issued, devices, type Adapter, type Device } from './contracts'
import type { create } from 'qrcode'
import { tr } from '../../i18n/language'
import type { Desktop } from '../../shell/desktop'
import { errorText } from '../../shell/catalog'
import { record } from '../../shell/records'

type Ticket = {
  endpoint: string
  deviceId: string
  url: string
  matrix: ReturnType<typeof create>['modules']
}
export function pairing(app: Desktop) {
  const interfaces = signal<Adapter[]>([])
  const address = signal('')
  const listening = signal<string | null>()
  const managed = () => listening() !== undefined
  const enabled = () => (managed() ? !!listening() : !!address())
  const changing = signal(false)
  let networkVersion = 0
  const ticket = signal<Ticket>()
  const phones = signal<Device[]>([])
  const loading = signal(true)
  const issuing = signal(false)
  const issue = signal('')
  const offline = signal(false)
  const rosterError = signal('')
  const ctrl = new AbortController()
  const options = computed(() =>
    interfaces().map((n) => ({
      value: n.address,
      label: `${n.address} (${n.name})${n.tailscale ? ' · Tailscale' : ''}`
    }))
  )
  let timeout: ReturnType<typeof setTimeout> | undefined
  function hide() {
    clearTimeout(timeout)
    const modal = app.surface()
    if (modal?.kind === 'mobile-qr' && modal.deviceId === ticket()?.deviceId) {
      app.surface.set(null)
    }
    ticket.set(undefined)
  }
  function select(next: string) {
    if (issuing() || next === address()) {
      return
    }
    hide()
    issue.set('')
    address.set(next)
  }
  function networkChanged(active: string | null | undefined) {
    if (active === undefined) {
      return
    }
    if (active !== listening()) {
      networkVersion++
      hide()
      listening.set(active)
    }
    if (active) {
      address.set(active)
    }
  }
  async function setAccess(on: boolean) {
    if (!managed() || changing() || loading() || issuing() || (on && !address())) {
      return
    }
    changing.set(true)
    issue.set('')
    try {
      const reply = network.parse(
        await app.client.call(
          'pairing.setMobileAccess',
          { address: on ? address() : null },
          15000,
          ctrl.signal
        )
      )
      if (!ctrl.signal.aborted) {
        networkChanged(reply.mobileAddress)
        if (!on) {
          await load()
        }
      }
    } catch (cause) {
      if (!ctrl.signal.aborted) {
        const message = errorText(cause)
        await load()
        issue.set(message)
      }
    } finally {
      changing.set(false)
    }
  }
  async function load() {
    const version = networkVersion
    loading.set(true)
    issue.set('')
    try {
      const reply = addresses.parse(
        await app.client.call('pairing.listNetworkInterfaces', {}, 15000, ctrl.signal)
      )
      if (ctrl.signal.aborted) {
        return
      }
      if (version === networkVersion) {
        networkChanged(reply.mobileAddress)
      }
      const rows = reply.interfaces
      interfaces.set(rows)
      if (listening() && !rows.some((row) => row.address === listening())) {
        issue.set(
          tr(
            'The selected network is no longer available. Turn off mobile access and choose another address.'
          )
        )
      } else if (!rows.some((r) => r.address === address())) {
        select(
          (rows.find((r) => r.hasDefaultRoute) ?? rows.find((r) => r.tailscale) ?? rows[0])
            ?.address ?? ''
        )
      }
    } catch (cause) {
      if (!ctrl.signal.aborted) {
        issue.set(errorText(cause))
      }
    } finally {
      if (!ctrl.signal.aborted) {
        loading.set(false)
      }
    }
  }
  function update(raw: unknown) {
    if (ctrl.signal.aborted) {
      return
    }
    const list = devices.safeParse(raw)
    if (!list.success) {
      rosterError.set(tr('Could not load paired devices.'))
      return
    }
    networkChanged(list.data.mobileAddress)
    const mobile = list.data.devices.filter((d) => d.scope === 'mobile')
    phones.set(mobile)
    rosterError.set('')
    if (mobile.some((p) => p.deviceId === ticket()?.deviceId)) {
      hide()
      app.toast(tr('Paired'))
    }
  }
  const unsubscribe = app.client.subscribe('pairing.subscribe', {}, update, (cause) => {
    if (ctrl.signal.aborted) {
      return
    }
    offline.set(true)
    rosterError.set(errorText(cause))
  })
  async function refresh() {
    if (offline()) {
      try {
        update(await app.client.call('pairing.listDevices', {}, 15000, ctrl.signal))
      } catch (cause) {
        if (!ctrl.signal.aborted) {
          rosterError.set(errorText(cause))
        }
      }
    }
  }
  const fallback = setInterval(() => void refresh(), 5000)
  function canGenerate() {
    return (
      !loading() &&
      !issuing() &&
      !changing() &&
      enabled() &&
      interfaces().some((row) => row.address === address())
    )
  }
  async function generate() {
    if (!canGenerate()) {
      return
    }
    hide()
    const version = networkVersion
    issuing.set(true)
    issue.set('')
    try {
      const { create } = await import('qrcode')
      if (ctrl.signal.aborted) {
        return
      }
      const result = await app.client.call(
        'pairing.createOffer',
        { scope: 'mobile', address: address(), rotate: true },
        30000,
        ctrl.signal
      )
      if (ctrl.signal.aborted) {
        return
      }
      const parsed = issued.safeParse(result)
      if (!parsed.success) {
        issue.set(
          record(result) && typeof result.guidance === 'string'
            ? result.guidance
            : tr('Could not generate QR code.')
        )
        return
      }
      if (version !== networkVersion) {
        return
      }
      const { deviceId, pairingUrl: url, endpoint } = parsed.data
      if (phones().some((d) => d.deviceId === deviceId)) {
        return
      }
      const matrix = create(url, { errorCorrectionLevel: 'M' }).modules
      ticket.set({ deviceId, url, matrix, endpoint })
      timeout = setTimeout(() => {
        hide()
        issue.set(tr('Pairing code expired. Generate a new one.'))
      }, 10 * 60_000)
    } catch {
      if (!ctrl.signal.aborted) {
        issue.set(tr('Could not generate QR code.'))
      }
    } finally {
      if (!ctrl.signal.aborted) {
        issuing.set(false)
      }
    }
  }
  function revoke(device: Pick<Device, 'deviceId' | 'name'>, pending = false) {
    app.open({
      kind: 'confirm',
      title: tr(pending ? 'Cancel pairing' : 'Revoke access'),
      description: pending
        ? tr('This pairing code will stop working.')
        : tr('Revoke access for {{name}}?', { name: device.name }),
      action: tr(pending ? 'Cancel pairing' : 'Revoke'),
      run: async () => {
        if (pending && ticket()?.deviceId !== device.deviceId) {
          return
        }
        const result = await app.client.call('pairing.revokeDevice', { deviceId: device.deviceId })
        if (!record(result) || !['revoked', 'not_found'].includes(String(result.status))) {
          throw new Error(tr('Could not revoke access.'))
        }
        if (ticket()?.deviceId === device.deviceId) {
          hide()
        }
        await refresh()
      }
    })
  }
  void load()
  cleanup(() => {
    ctrl.abort()
    clearInterval(fallback)
    hide()
    void unsubscribe().catch(() => {})
  })
  return {
    options,
    managed,
    enabled,
    changing,
    setAccess,
    canGenerate,
    address,
    select,
    ticket,
    phones,
    issue,
    rosterError,
    loading,
    issuing,
    load,
    generate,
    revoke
  }
}
