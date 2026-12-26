import assert from 'node:assert/strict'
import { once } from 'node:events'
import { realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve, sep } from 'node:path'
import { chatWorkspace, startHost } from './chat-fixture.mjs'
import { temporaryRuntime } from './live-daemon.mjs'
import { clients, localInference } from './live-inference.mjs'

export const model = 'sunshine-test'

export function rejectRequest(res, message) {
  res.writeHead(400, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }))
}

export async function withInstalledAgent(agent, respond, run) {
  assert.ok(clients.includes(agent), 'Use claude, codex or agy')
  let host
  let app
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://127.0.0.1').pathname
      res.setHeader('Content-Type', 'application/json')
      if (path === '/health') {
        return res.end('{}')
      }
      if (req.method === 'GET' && path.endsWith('/models')) {
        return res.end(
          JSON.stringify({
            object: 'list',
            data: [{ id: model, object: 'model', owned_by: 'local' }]
          })
        )
      }
      req.setEncoding('utf8')
      let body = ''
      for await (const chunk of req) {
        body += chunk
      }
      if (path.endsWith('/count_tokens')) {
        return res.end('{"input_tokens":32}')
      }
      if (req.method === 'POST' && /\/(responses|completions|messages)$/.test(path)) {
        return respond(res, JSON.parse(body))
      }
      rejectRequest(res, 'Unexpected local test request')
    } catch (error) {
      if (!req.destroyed || !res.destroyed) {
        console.error(error.message)
      }
      res.destroy()
    }
  })

  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const inference = localInference(agent, {
      SUNSHINE_TEST_LLM_PORT: String(server.address().port),
      SUNSHINE_TEST_LLM_MODEL: model
    })
    host = await temporaryRuntime(false, inference.env)
    await inference.setup(host.home, chatWorkspace)
    app = await startHost(host)
    const paths = await app.call('cli.localAgentPaths')
    assert.equal(paths[agent]?.state, 'found', 'Install the agent CLI on PATH')
    const exe = await realpath(paths[agent].executablePath)
    const doubles = resolve(import.meta.dirname, '../tests/harnesses')
    assert.ok(!exe.startsWith(doubles + sep), 'Remove harnesses from PATH')
    console.log('Testing', agent, exe, 'with a loopback HTTP test server')
    const chat = await app.create(agent)
    async function restart() {
      await chat.stop()
      app.close()
      await host.stop()
      app = await startHost(host, true)
      return { app, resumed: await app.observe(chat.sessionId) }
    }
    await run(chat, restart, (request) => app.session('send', request))
  } finally {
    app?.close()
    server.closeAllConnections()
    server.close()
    await host?.cleanup()
  }
}
