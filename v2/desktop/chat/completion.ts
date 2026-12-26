import { tr } from '../i18n/language'
import { computed, effect, keymap, signal, type InputRef } from 'nsh'
import type { AgentSessionSlashCommand } from '../../shared/agent-session/agent-session-wire'
import { matchingPaths } from '../workspaces/quick-open'
import { fileReference } from './attachments'
import type { Chat } from './session'

type Choice = {
  label: string
  description?: string
  value: string
  file?: boolean
  command?: AgentSessionSlashCommand
}

export function completion(chat: Chat, field: () => InputRef | undefined) {
  const focus = signal(false)
  const composing = signal(false)
  const caret = signal<number>()
  const dismissed = signal(false)
  const index = signal(0)
  const results = signal<Choice[]>([])
  const token = computed(() => {
    if (composing() || dismissed()) {
      return
    }
    const text = chat.text()
    const end = Math.min(caret() ?? text.length, text.length)
    const prefix = text.slice(0, end)
    const match = /(?:^|\s)(@[^\s@]*)$/u.exec(prefix) ?? /^(\/[^\s/]*)$/u.exec(prefix)
    if (!match || match[1].length > 240) {
      return
    }
    return {
      query: match[1].slice(1),
      file: match[1][0] === '@',
      start: end - match[1].length,
      end
    }
  })
  const entries = computed<Choice[]>(() => {
    const target = token()
    if (!target) {
      return []
    }
    if (target.file) {
      return results()
    }
    const commands = new Map<string, AgentSessionSlashCommand>()
    for (const name of ['side', 'btw']) {
      commands.set(name, {
        name,
        kind: 'command',
        description: tr('Ask a question in a separate chat')
      })
    }
    for (const name of chat.menu.options()?.conversationCommands ?? []) {
      commands.set(name, { kind: 'command', name })
    }
    for (const row of [...chat.menu.commands(), ...(chat.state().commands ?? [])]) {
      if (!row.mcp && !row.unavailableReason) {
        const key = row.kind === 'skill' && row.path ? `skill\u0000${row.path}` : row.name
        commands.set(key, row)
      }
    }
    const counts = new Map<string, number>()
    for (const { name } of commands.values()) {
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return [...commands.values()]
      .filter((item) => item.name.toLowerCase().includes(target.query.toLowerCase()))
      .sort(
        (a, b) => Number(b.name.startsWith(target.query)) - Number(a.name.startsWith(target.query))
      )
      .map((item) => ({
        label: `/${item.name}`,
        description:
          item.kind === 'skill' && item.path && (counts.get(item.name) ?? 0) > 1
            ? item.path
            : item.description,
        value: item.kind === 'skill' && item.path ? `$${item.name}` : `/${item.name}`,
        command: item
      }))
  })
  effect(() => {
    const target = token()
    results.set([])
    index.set(0)
    if (!target?.file) {
      return
    }
    const request = new AbortController()
    const timer = setTimeout(() => {
      void matchingPaths(chat.app, chat.workspace, target.query, request.signal)
        .then((paths) => {
          if (!request.signal.aborted) {
            results.set(
              paths
                .filter((path) => !/[\p{Cc}]/u.test(path))
                .map((path) => ({ label: path, value: fileReference(path), file: true }))
            )
          }
        })
        .catch((error) => {
          if (!request.signal.aborted) {
            chat.app.fail(error)
          }
        })
    }, 85)
    return () => {
      clearTimeout(timer)
      request.abort()
    }
  })
  function choose(row: Choice) {
    const match = token()
    if (!match) {
      return
    }
    const text = chat.text()
    const suffix = text.slice(match.end)
    const insert = row.value + (/^\s/u.test(suffix) ? '' : ' ')
    const input = field()
    if (!input) {
      return
    }
    const command = row.command
    if (command?.kind === 'skill' && command.path) {
      chat.pickSkill({ name: command.name, path: command.path })
    }
    input.focus()
    input.setSelection(match.start, match.end)
    input.insertText(insert)
    dismissed.set(true)
  }
  function accept() {
    const row = entries()[index()]
    if (row) {
      choose(row)
    }
    return !!row
  }
  function move(step: number) {
    const count = entries().length
    if (count) {
      index.update((i) => (i + step + count) % count)
    }
  }
  effect(() => {
    if (!focus() || !entries().length || chat.app.surface()) {
      return
    }
    return keymap.bind(
      {
        up: () => move(-1),
        down: () => move(1),
        tab: () => {
          accept()
        },
        escape: () => dismissed.set(true)
      },
      { when: 'always' }
    )
  })
  function edit(value: string) {
    caret.set(undefined)
    dismissed.set(false)
    chat.update(value)
  }
  function select(start: number, end: number) {
    caret.set(start === end ? start : 0)
  }
  const ignored = signal('')
  const suggestion = computed(() => {
    if (
      chat.text() ||
      chat.files().length ||
      composing() ||
      !chat.ready() ||
      chat.working() ||
      chat.sending() ||
      chat.state().queuedMessages?.length ||
      chat.prompts.blocksSend() ||
      !chat.app.settings.checked('nativeChatPromptSuggestions', true)
    ) {
      return
    }
    const prompt = chat.state().promptSuggestion
    return prompt?.text.trim() && prompt.id !== ignored() ? prompt : undefined
  })
  function takeSuggestion() {
    const prompt = suggestion()
    const input = field()
    if (!input || !prompt) {
      return
    }
    ignored.set(prompt.id)
    input.focus()
    input.insertText(prompt.text)
  }
  effect(() => {
    const prompt = suggestion()
    if (focus() && !chat.app.surface() && prompt) {
      return keymap.bind(
        { tab: takeSuggestion, escape: () => ignored.set(prompt.id) },
        { when: 'always' }
      )
    }
  })
  const start = computed(() => Math.max(0, Math.min(index() - 3, entries().length - 5)))
  return {
    focus,
    composing,
    index,
    entries,
    choose,
    accept,
    start,
    edit,
    select,
    token,
    suggestion,
    takeSuggestion
  }
}
export type Completions = ReturnType<typeof completion>
