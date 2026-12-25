// Run after pnpm build:desktop:bun-aot --smoke. Serve this checkout's real binary locally.
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { temporaryRuntime, testEnvironment } from './live-daemon.mjs'
import { connectDesktop } from './live-session.mjs'

const binary = new URL(
  `../../out/desktop-bun-aot/orca-runtime${process.platform === 'win32' ? '.exe' : ''}`,
  import.meta.url
)
const size = statSync(binary).size
const hasher = createHash('sha256')
for await (const chunk of createReadStream(binary)) {
  hasher.update(chunk)
}
const checksum = hasher.digest('hex')
let mode = 'hold'
const server = createServer((request, response) => {
  if (request.url === '/helper.sha256') {
    return response.end(mode === 'bad' ? '0'.repeat(64) : checksum)
  }
  if (request.url !== '/helper') {
    return response.writeHead(404).end()
  }
  response.writeHead(200, { 'content-length': size })
  if (mode === 'hold') {
    return response.flushHeaders()
  }
  createReadStream(binary).pipe(response)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const host = await temporaryRuntime(false, {
  ...testEnvironment(),
  ORCA_BUN_AOT_RUNTIME_URL: `http://127.0.0.1:${server.address().port}/helper`
})
let client
async function connect() {
  const { url, headers } = await host.start()
  client = await connectDesktop(url, headers)
}
const action = (action) => client.call('experimental.bunAot', { action })
async function until(test) {
  for (let i = 0; i < 120; i++) {
    const result = await action('status')
    if (test(result)) {
      return result
    }
    await delay(125)
  }
  throw new Error(`Unexpected helper status ${JSON.stringify(await action('status'))}`)
}
try {
  await connect()
  const settings = async (desktopExperiments) =>
    (
      await client.call(
        desktopExperiments ? 'settings.update' : 'settings.get',
        desktopExperiments ? { desktopExperiments } : {}
      )
    ).settings.desktopExperiments
  assert.equal((await settings()).agentHibernation, false)
  assert.equal((await settings({ agentHibernation: true, idleMinutes: 5 })).idleMinutes, 5)
  assert.equal((await settings({ sharedCodex: true })).agentHibernation, true)
  await assert.rejects(settings({ idleMinutes: 0 }))
  await assert.rejects(settings({ idleMinutes: 1441 }))
  assert.equal((await settings()).idleMinutes, 5)
  assert.equal((await action('status')).state, 'not-installed')
  await action('install')
  await until((s) => s.state === 'downloading')
  await action('cancel')
  assert.equal((await action('status')).state, 'not-installed')
  mode = 'bad'
  await action('install')
  const failed = await until((s) => !s.busy)
  assert.equal(failed.enabled, false)
  assert.equal(failed.state, 'error')
  assert.match(failed.error, /checksum/i)
  mode = 'ok'
  await action('install')
  const ready = await until((s) => !s.busy)
  assert.equal(ready.state, 'ready')
  assert.equal(ready.enabled, true)
  assert.equal(ready.activeInSession, false)
  assert.equal('binaryPath' in ready, false)
  client.close()
  await host.stop()
  await connect()
  assert.equal((await settings()).sharedCodex, true)
  assert.equal((await action('status')).activeInSession, true)
  await action('remove')
  const off = await action('status')
  assert.equal(off.enabled, false)
  assert.equal(off.state, 'not-installed')
  assert.equal(off.activeInSession, false)
  console.log(
    'PASS idle timer bounds, shared Codex setting, compiled helper cancellation, checksum refusal, verified install, boot and removal'
  )
} finally {
  server.close()
  server.closeAllConnections()
  client?.close()
  await host.cleanup()
}
