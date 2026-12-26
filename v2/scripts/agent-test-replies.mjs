import { randomUUID } from 'node:crypto'
import { model } from './agent-test-server.mjs'

function codexStream(emit, text, id) {
  const response = {
    id: `resp_${randomUUID().replaceAll('-', '')}`,
    object: 'response',
    model,
    created_at: Math.floor(Date.now() / 1000),
    status: 'in_progress',
    output: []
  }
  const block = { type: 'output_text', text, annotations: [] }
  const item = { type: 'message', role: 'assistant', id, status: 'completed', content: [block] }
  const index = { item_id: id, output_index: 0, content_index: 0 }
  emit('response.created', { response })
  emit('response.in_progress', { response })
  emit('response.output_item.added', {
    output_index: 0,
    item: { ...item, status: 'in_progress', content: [] }
  })
  emit('response.content_part.added', { ...index, part: { ...block, text: '' } })
  emit('response.output_text.delta', { ...index, delta: text })
  return () => {
    emit('response.output_text.done', { ...index, text })
    emit('response.content_part.done', { ...index, part: block })
    emit('response.output_item.done', { output_index: 0, item })
    emit('response.completed', {
      response: {
        ...response,
        status: 'completed',
        output: [item],
        usage: { input_tokens: 50, output_tokens: 8, total_tokens: 58 }
      }
    })
  }
}

function claudeStream(emit, text, id) {
  const message = {
    id,
    type: 'message',
    role: 'assistant',
    model,
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 50, output_tokens: 0 }
  }
  emit('message_start', { message })
  emit('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
  emit('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
  return () => {
    emit('content_block_stop', { index: 0 })
    emit('message_delta', {
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 8 }
    })
    emit('message_stop', {})
  }
}

export function startReply(agent, res, body, text) {
  const id = `msg_${randomUUID().replaceAll('-', '')}`
  if (!body.stream) {
    return () => {
      const msg = { role: 'assistant', content: text }
      if (agent === 'claude') {
        return res.end(
          JSON.stringify({
            type: 'message',
            id,
            role: 'assistant',
            model,
            content: [{ type: 'text', text }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 50, output_tokens: 8 }
          })
        )
      }
      res.end(
        JSON.stringify({
          id,
          model,
          created: Math.floor(Date.now() / 1000),
          object: 'chat.completion',
          choices: [{ index: 0, message: msg, finish_reason: 'stop' }]
        })
      )
    }
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  if (agent === 'antigravity') {
    const base = {
      id,
      model,
      created: Math.floor(Date.now() / 1000),
      object: 'chat.completion.chunk'
    }
    const delta = (part, reason = null) => {
      const frame = { ...base, choices: [{ index: 0, delta: part, finish_reason: reason }] }
      res.write(`data: ${JSON.stringify(frame)}\n\n`)
    }
    delta({ role: 'assistant', content: text })
    return (tail) => {
      if (tail) {
        delta({ content: tail })
      }
      delta({}, 'stop')
      res.end('data: [DONE]\n\n')
    }
  }
  let sequence = 0
  const emit = (type, fields) => {
    const frame = { type, ...fields }
    if (agent === 'codex') {
      frame.sequence_number = ++sequence
    }
    res.write(`event: ${type}\ndata: ${JSON.stringify(frame)}\n\n`)
  }
  const finish = (agent === 'codex' ? codexStream : claudeStream)(emit, text, id)
  return () => {
    finish()
    res.end()
  }
}
