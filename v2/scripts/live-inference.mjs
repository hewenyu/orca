import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { testEnvironment } from './live-daemon.mjs'
import { requireChatAgent } from './live-chat.mjs'

export const clients = ['codex', 'claude', 'antigravity']

async function waitForModel(url) {
  const deadline = Date.now() + 90000
  for (;;) {
    const status = await fetch(`${url}/health`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(5000)
    })
    await status.body?.cancel()
    if (status.status !== 503) {
      return
    }
    if (Date.now() >= deadline) {
      throw new Error('The local inference server is still unavailable after 90 seconds')
    }
    await delay(500)
  }
}

export function localInference(agent, settings = process.env) {
  assert.ok(clients.includes(agent), 'Expected codex, claude or antigravity')
  const {
    SUNSHINE_TEST_LLM_PORT: port,
    SUNSHINE_TEST_LLM_MODEL: model,
    SUNSHINE_TEST_LLM_KEY: key = 'sunshine-local'
  } = settings
  assert.ok(
    port && /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535,
    'Set SUNSHINE_TEST_LLM_PORT'
  )
  assert.ok(model && /^[\w.-][\w./:-]{0,127}$/.test(model), 'Set SUNSHINE_TEST_LLM_MODEL')
  const url = `http://127.0.0.1:${port}`
  const cli = {
    ...testEnvironment(),
    BROWSER: '/bin/false',
    CI: 'true'
  }
  const providers = {
    codex: { SUNSHINE_LLM_KEY: key },
    claude: {
      ANTHROPIC_BASE_URL: url,
      ANTHROPIC_AUTH_TOKEN: key,
      ANTHROPIC_MODEL: model,
      ANTHROPIC_DEFAULT_SONNET_MODEL: model,
      ANTHROPIC_DEFAULT_OPUS_MODEL: model,
      ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
      CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING: '1'
    },
    antigravity: {
      AGY_LLM_GATEWAY_URL: url,
      AGY_LLM_GATEWAY_WIRE_PROTOCOL: 'openai',
      AGY_LLM_GATEWAY_API_KEY: key,
      AGY_DISABLE_AUTO_UPDATE: '1'
    }
  }
  return {
    env: { ...cli, ...providers[agent] },
    async setup(home, workspace = 'Sunshine') {
      await waitForModel(url)
      if (agent !== 'codex') {
        return
      }
      await mkdir(join(home, '.codex'), { mode: 0o700 })
      await writeFile(
        join(home, '.codex/config.toml'),
        `model = "${model}"
model_provider = "sunshine_local"
model_context_window = 32768
approval_policy = "on-request"
sandbox_mode = "read-only"
check_for_update_on_startup = false
[features]
daemon_auto_start = false
[model_providers.sunshine_local]
name = "Sunshine offline test"
base_url = "${url}/v1"
wire_api = "responses"
env_key = "SUNSHINE_LLM_KEY"
request_max_retries = 0
stream_max_retries = 0
stream_idle_timeout_ms = 700000
[analytics]
enabled = false
[projects.${JSON.stringify(join(home, workspace))}]
trust_level = "trusted"
`
      )
    },
    check: (client) => requireChatAgent(client, agent),
    async verify(client) {
      const { snapshots } = await client.call('session.tabs.listAll')
      const sessions = snapshots.flatMap((row) =>
        row.tabs.filter((tab) => tab.type === 'agent-session' && tab.agent === agent)
      )
      assert.equal(sessions.length, agent === 'codex' ? 3 : 1)
      assert.equal(new Set(sessions.map((tab) => tab.sessionId)).size, sessions.length)
      const histories = []
      for (const { sessionId } of sessions) {
        const { page } = await client.call('agentSession.history', {
          sessionId,
          direction: 'tail',
          limit: 40
        })
        const messages = page.items.map((row) => row.body)
        const parent = messages.findLast((row) => row.presentation === 'forked-from')?.forkedFrom
          ?.sessionId
        const content = (role) =>
          messages
            .filter((row) => row.role === role)
            .map((row) =>
              row.blocks
                .filter((b) => b.type === 'text')
                .map((b) => b.text)
                .join('')
                .trim()
            )
        const prompts = content('user')
        const replies = content('assistant')
        const turns = messages.filter((row) => row.kind === 'turn')
        assert.equal(turns.length, replies.length, 'Expected a complete turn for each reply')
        assert.equal(prompts.length, replies.length, 'Expected one reply per prompt')
        for (const turn of turns) {
          assert.equal(turn.state, 'completed')
          assert.equal(turn.outcome, 'success')
        }
        assert.ok(prompts[0]?.startsWith('Respond only with SUN_READY.'))
        assert.ok(/^SUN_READY[.!]?$/.test(replies[0]), 'Unexpected assistant reply')
        histories.push({ sessionId, parent, prompts, replies })
      }
      const original = histories.find((item) => !item.parent)
      assert.equal(original?.replies.length, 1, 'Original chat received an extra message')
      if (agent === 'codex') {
        // A native fork of an inherited Codex reply points to the original provider thread.
        const forks = histories.filter((item) => item.parent === original.sessionId)
        assert.equal(forks.length, 2, 'Both copies must point to the original reply')
        const child = forks.find((item) => item.replies.length === 1)
        assert.deepEqual(child?.prompts, original.prompts, 'Fork was not independent')
        assert.deepEqual(child.replies, original.replies)
        const side = forks.find((item) => item !== child)
        assert.equal(side.replies.length, 2, 'Side question must be sent once')
        assert.equal(side.prompts[0], original.prompts[0])
        assert.equal(side.replies[0], original.replies[0])
        assert.ok(side.prompts[1].startsWith('Respond only with SUN_SIDE.'))
        assert.ok(/^SUN_SIDE[.!]?$/.test(side.replies[1]), 'Unexpected side reply')
      }
      console.log(`PASS ${agent} returned the expected text via the local model`)
    }
  }
}
