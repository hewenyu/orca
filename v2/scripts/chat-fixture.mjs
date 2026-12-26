import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isCatalog, isEvent, isHistory, isOptions } from '../desktop/chat/wire.ts'
import { isAdmissibleAgentJournalRenderItem } from '../shared/agent-session/journal/agent-session-journal-schemas.ts'
import { structuredAgentSessionCreateParams } from '../shared/agent-session/lifecycle/operations/structured-agent-session-create.ts'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionPayloadFingerprint
} from '../shared/agent-session/lifecycle/operations/structured-agent-session-mutation.ts'
import {
  structuredAgentSessionMessageSendMutation,
  structuredAgentSessionSendBody
} from '../shared/agent-session/requests/structured-agent-session-send-mutation.ts'
import {
  EMPTY_STRUCTURED_AGENT_SESSION,
  reduceStructuredAgentSession
} from '../shared/agent-session/view/live-read/structured-agent-session-reducer.ts'
import { connectDesktop } from './live-session.mjs'

export const operation = () => createStructuredAgentSessionOperationId(randomUUID)
export const message = (text) => structuredAgentSessionSendBody(text, [])

export async function eventually(check, desc, timeout = 10000) {
  const end = Date.now() + timeout
  do {
    const value = await check()
    if (value) {
      return value
    }
    await delay(25)
  } while (Date.now() < end)
  throw new Error(`Timed out waiting for ${desc}`)
}

export const chatWorkspace = 'Sunshine 工作区 🎯'

export async function startHost(host, restart = false) {
  const cwd = join(host.home, chatWorkspace)
  const { url, headers } = await host.start()
  const client = await connectDesktop(url, headers)
  const call = (method, params = {}) => client.call(method, params, 90000)
  if (!restart) {
    await mkdir(cwd)
    await call('repo.add', { path: cwd })
  }
  const workspace = (await call('worktree.list')).worktrees.find((entry) => entry.path === cwd)
  assert.ok(workspace, 'missing fixture workspace')
  const worktree = `id:${workspace.id}`
  const session = (method, params) => call(`agentSession.${method}`, params)

  async function observe(sessionId) {
    let state = EMPTY_STRUCTURED_AGENT_SESSION
    let streamError
    const stop = client.subscribe(
      'agentSession.subscribe',
      { sessionId },
      (event) => {
        try {
          assert.ok(
            isEvent(event, sessionId),
            `invalid chat event ${JSON.stringify(event).slice(0, 800)}`
          )
          state = reduceStructuredAgentSession(state, {
            type: 'event',
            event,
            opensSubscription: !state.fence
          })
        } catch (error) {
          streamError ??= error
        }
      },
      (error) => {
        streamError ??= error
      }
    )
    function current() {
      if (streamError) {
        throw streamError
      }
      return state
    }
    await eventually(() => current().fence, 'chat snapshot')
    const read = (name, fields = {}) => session(name, { sessionId, ...fields })
    const request = (
      text,
      clientOperationId = operation(),
      delivery = 'queue-if-active',
      control = {}
    ) =>
      structuredAgentSessionMessageSendMutation({
        sessionId,
        clientOperationId,
        expectedRuntimeFence: current().fence,
        body: message(text),
        delivery,
        ...control
      })
    async function send(text, ...args) {
      const params = request(text, ...args)
      const result = await session('send', params)
      assert.equal(result.ok, true, JSON.stringify(result.refusal))
      assert.equal(result.value.clientMessageId, params.envelope.clientOperationId)
      return result.value.clientMessageId
    }
    async function mutate(name, fields = {}, op = operation()) {
      const action = name.replace(
        /^respondTo(Question|Approval)$/,
        (_, type) => `respondTo:${type.toLowerCase()}`
      )
      const method = `agentSession.${action}`
      return session(name, {
        envelope: {
          sessionId,
          clientOperationId: op,
          expectedRuntimeFence: current().fence,
          payloadFingerprint: structuredAgentSessionPayloadFingerprint({
            method,
            sessionId,
            fields
          })
        },
        ...fields
      })
    }
    async function history(fields) {
      const result = await read('history', fields)
      assert.ok(isHistory(result, sessionId), 'invalid chat history')
      for (const row of result.page.items) {
        assert.ok(
          isAdmissibleAgentJournalRenderItem(row),
          `invalid journal row ${JSON.stringify(row).slice(0, 800)}`
        )
      }
      return result.page
    }
    const wait = (requestId, timeoutMs = 8000) => call('agent.wait', { requestId, timeoutMs })
    async function done(id, expected = 'success') {
      const result = await wait(id)
      assert.equal(result.status, 'done', JSON.stringify(result))
      assert.equal(result.outcome, expected, JSON.stringify(result))
      await eventually(() => !current().working, 'turn completion in the desktop reducer')
      return result
    }
    const pending = async () =>
      eventually(async () => {
        const { requests } = await read('currentRequests')
        return requests.find(({ body }) => body.resolution?.state === 'pending')
      }, 'provider question or approval')
    const latestReply = async () =>
      (await history()).items
        .findLast(({ body }) => body.role === 'assistant')
        ?.body.blocks.map((b) => b.text)
        .join('')
    async function checkOptions() {
      assert.ok(isOptions(await read('options')))
      assert.ok(isCatalog(await read('modelCatalog')))
    }
    return {
      sessionId,
      current,
      stop,
      read,
      request,
      send,
      mutate,
      history,
      wait,
      done,
      pending,
      latestReply,
      checkOptions
    }
  }

  async function create(agent, options = {}, firstMessage, forkFrom) {
    const sessionId = randomUUID()
    const tabId = randomUUID()
    const params = structuredAgentSessionCreateParams({
      sessionId,
      agent,
      tabId,
      randomUuid: randomUUID,
      worktree,
      firstMessage,
      ...(forkFrom ? { forkFrom } : { options: { permissionMode: 'ask', ...options } })
    })
    const result = await session('create', params)
    assert.equal(result.ok, true, JSON.stringify(result.refusal))
    assert.equal(result.value.sessionId, sessionId)
    assert.equal(result.value.tabId, tabId)
    assert.equal(result.session.cwd, cwd)
    const chat = await observe(sessionId)
    await chat.checkOptions()
    return { ...chat, params, result }
  }
  return {
    call,
    session,
    create,
    observe,
    worktree,
    cwd,
    close: () => client.close(),
    connect: () => connectDesktop(url, headers)
  }
}
