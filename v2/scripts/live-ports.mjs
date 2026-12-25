import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'

export async function serveWorkspacePage(home, client) {
  const listener = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { createServer } from 'node:http'
    const server=createServer((_,response)=>{
      response.writeHead(200,{'Content-Type':'text/html'})
      response.end('<title>Sunshine listener test</title>')
    })
    server.listen(0,'127.0.0.1',()=>process.send(server.address().port))
  `
    ],
    {
      cwd: join(home, 'Sunshine'),
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: { HOME: home }
    }
  )
  const exit = once(listener, 'exit')
  const cleanup = async () => {
    if (listener.exitCode === null && listener.signalCode === null) {
      listener.kill()
    }
    await exit
  }
  try {
    const [port] = await once(listener, 'message', { signal: AbortSignal.timeout(6000) })
    const { ports } = await client.call('workspacePorts.scan')
    const row = ports.find((item) => item.port === port && item.pid === listener.pid)
    assert.equal(row?.kind, 'workspace')
    assert.equal(row.owner.path, join(home, 'Sunshine'))
    return {
      cleanup,
      async verify() {
        assert.ok(
          listener.signalCode || listener.exitCode !== null,
          'The selected process must stop'
        )
        const current = await client.call('workspacePorts.scan')
        assert.equal(
          current.ports.some((item) => item.pid === listener.pid && item.port === port),
          false
        )
        console.log('PASS stopped only the fixture web server and rechecked the live listener list')
      }
    }
  } catch (error) {
    await cleanup()
    throw error
  }
}
