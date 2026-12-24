import { cleanup, mount, signal, Text } from 'nsh'
// oxlint-disable-next-line unicorn/prefer-node-protocol -- NSH exposes this native module under its bare name.
import { homedir } from 'os'
import { openRuntime } from '../desktop/connection'
import { terminalMultiplex } from '../desktop/terminal'
import { TerminalStreamOpcode as Op } from '../../src/shared/terminal/stream/terminal-stream-protocol'

async function run() {
  if (!/\/sunshine-live-[\w-]+$/.test(homedir())) {
    throw new Error('Run verify-local.mjs --gtk with a temporary host')
  }
  const client = await openRuntime()
  try {
    const list = await client.call('repo.list')
    const tree = await client.call('worktree.list')
    if (
      !list ||
      typeof list !== 'object' ||
      !('repos' in list) ||
      !Array.isArray(list.repos) ||
      !tree ||
      typeof tree !== 'object' ||
      !('worktrees' in tree) ||
      !Array.isArray(tree.worktrees)
    ) {
      throw new Error('Expected isolated Git repository')
    }
    const repo = list.repos.find((item) => item.path === `${homedir()}/repo`)
    const worktree = tree.worktrees.find((item) => item.repoId === repo?.id)
    if (!repo || !worktree || worktree.path !== repo.path) {
      throw new Error('Expected test worktree')
    }
    const result = await client.call('terminal.create', { worktree: `id:${worktree.id}` })
    if (
      !result ||
      typeof result !== 'object' ||
      !('terminal' in result) ||
      !result.terminal ||
      typeof result.terminal !== 'object' ||
      !('handle' in result.terminal) ||
      typeof result.terminal.handle !== 'string'
    ) {
      throw new Error('Terminal creation failed')
    }
    const decoder = new TextDecoder()
    const nonce = String(Date.now())
    let output = ''
    let failed: Error | undefined
    const mux = terminalMultiplex(
      client,
      () => {},
      (frame) => {
        if (frame.opcode === Op.Output) {
          output += decoder.decode(frame.payload, { stream: true })
        } else if (frame.opcode === Op.Error) {
          failed = new Error('Terminal server error')
        }
      },
      (e) => {
        failed = e
      },
      `nsh-${nonce}`
    )
    try {
      await mux.attach(1, result.terminal.handle)
      await mux.resize(1, 104, 33)
      await mux.input(1, `stty size; printf '阳光_%s\\n' '${nonce}'\r`)
      const end = Date.now() + 10000
      while (!output.includes('33 104') || !output.includes(`阳光_${nonce}`)) {
        if (failed || Date.now() >= end) {
          throw failed ?? new Error('GTK PTY resize or UTF-8 echo failed')
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 50))
      }
      await mux.detach(1)
    } finally {
      await mux.close()
    }
    await client.call('status.get')
  } finally {
    client.close()
  }
}

mount(() => {
  const message = signal('Connecting')
  let closed = false
  cleanup(() => {
    closed = true
  })
  void run().then(
    () => {
      if (!closed) {
        message.set('PTY verified')
      }
    },
    (error) => {
      if (!closed) {
        message.set(error instanceof Error ? error.message : 'Failed')
      }
    }
  )
  return <Text>{message()}</Text>
})
