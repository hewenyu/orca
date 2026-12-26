import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { PNG } from 'pngjs'
import { pairMobile } from './live-mobile.mjs'

const privateImage = 'qr-private.png'

async function containsSymbol(image, url) {
  const { default: QR } = await import('qrcode')
  const { width, height, data } = image
  const { modules } = QR.create(url, { errorCorrectionLevel: 'M' })
  function black(x, y) {
    const i = (y * width + x) * 4
    return data[i] < 32 && data[i + 1] < 32 && data[i + 2] < 32
  }
  function matches(x, y, step) {
    if (x + modules.size * step > width || y + modules.size * step > height) {
      return false
    }
    const half = Math.floor(step / 2)
    for (let r = 0; r < modules.size; r++) {
      for (let c = 0; c < modules.size; c++) {
        if (black(x + c * step + half, y + r * step + half) !== Boolean(modules.get(r, c))) {
          return false
        }
      }
    }
    return true
  }
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      if (!black(x, y) || black(x - 1, y) || black(x, y - 1)) {
        continue
      }
      let run = 1
      while (x + run < width && black(x + run, y)) {
        run++
      }
      if (run % 7 === 0 && matches(x, y, run / 7)) {
        return true
      }
    }
  }
  return false
}

async function joinMobile(client, terminal, index) {
  const phone = { id: `demo-phone-${index}`, type: 'mobile' }
  const viewport = { cols: 34, rows: 21 }
  const args = { terminal, client: phone, viewport }
  const { promise, resolve, reject } = Promise.withResolvers()
  const detach = client.subscribe(
    'terminal.subscribe',
    { ...args, capabilities: { terminalBinaryStream: 1 } },
    (event) => {
      if (event.type === 'subscribed') {
        resolve()
      }
    },
    reject
  )
  const timeout = setTimeout(() => reject(new Error('Mobile subscription timeout')), 9000)
  await promise.finally(() => clearTimeout(timeout))
  await client.call('terminal.setDisplayMode', { ...args, mode: 'auto' })
  return detach
}

export function phoneFixture(home, client, repo) {
  let revoked
  let handles = []
  async function during(child) {
    async function checkpoint(name) {
      const path = join(home, name)
      while (!existsSync(path)) {
        if (child.exitCode !== null || child.signalCode !== null) {
          return false
        }
        await delay(40)
      }
      return true
    }
    if (!(await checkpoint(privateImage))) {
      return
    }
    const file = join(home, privateImage)
    await delay(100)
    const image = PNG.sync.read(await readFile(file))
    await unlink(file)
    const enlargedFile = join(home, 'qr-private-large.png')
    const enlarged = PNG.sync.read(await readFile(enlargedFile))
    await unlink(enlargedFile)
    const { interfaces, mobileAddress } = await client.call('pairing.listNetworkInterfaces')
    const adapter =
      interfaces.find((i) => i.hasDefaultRoute) ??
      interfaces.find((i) => i.tailscale) ??
      interfaces[0]
    assert.equal(mobileAddress, adapter.address)
    const offer = await client.call('pairing.createOffer', {
      scope: 'mobile',
      address: adapter.address
    })
    assert.ok(
      offer.available && (await containsSymbol(image, offer.pairingUrl)),
      'Canvas must show the issued pairing code'
    )
    assert.ok(
      await containsSymbol(enlarged, offer.pairingUrl),
      'Enlarged QR must match the same offer'
    )
    const registry = JSON.parse(
      await readFile(join(home, '.sunshine', 'sunshine-devices.json'), 'utf8')
    )
    const device = (registry.devices ?? registry).find((d) => d.deviceId === offer.deviceId)
    assert.ok(
      device?.offerExpiresAt > Date.now() + 9 * 60000 &&
        device.offerExpiresAt <= Date.now() + 10 * 60000
    )
    revoked = await pairMobile(offer)
    if (!(await checkpoint('prefs-fit-start.png'))) {
      return
    }
    await revoked()
    assert.equal((await client.call('pairing.listDevices')).devices.length, 0)
    assert.equal((await client.call('settings.get')).settings.machineName, 'Linux demo')
    console.log(
      'PASS Canvas matches expiring pairing offer, E2EE client, device removal and machine name'
    )
    const tree = (await client.call('worktree.list')).worktrees.find((t) => t.path === repo)
    for (let i = 0; i < 50 && handles.length !== 2; i++) {
      const { terminals } = await client.call('terminal.list', {
        worktree: `id:${tree.id}`,
        includePreview: false
      })
      handles = terminals.filter((t) => t.ptyId).map((t) => t.handle)
      if (handles.length !== 2) {
        await delay(100)
      }
    }
    assert.equal(handles.length, 2)
    const stops = []
    for (const [index, handle] of handles.entries()) {
      stops.push(await joinMobile(client, handle, index))
    }
    if (!(await checkpoint('prefs-fit-reset.png'))) {
      return
    }
    for (const terminal of handles) {
      assert.equal((await client.call('terminal.getDisplayMode', { terminal })).mode, 'desktop')
    }
    for (const stop of stops) {
      await stop()
    }
    const stop = await joinMobile(client, handles[0], 3)
    await delay(400)
    await stop()
  }
  async function verify() {
    const { mobileAddress } = await client.call('pairing.setMobileAccess', { address: null })
    assert.equal(mobileAddress, null)
    assert.equal((await client.call('pairing.listNetworkInterfaces')).mobileAddress, null)
    assert.equal(
      (await client.call('terminal.getDisplayMode', { terminal: handles[0] })).mode,
      'desktop'
    )
    console.log('PASS simultaneous take-back and held phone size restored in the live desktop')
  }
  return { during, verify }
}
