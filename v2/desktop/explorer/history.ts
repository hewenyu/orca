import { tr } from '../i18n/language'
import { signal } from 'nsh'
type Step = { undo: () => Promise<void>; redo: () => Promise<void> }
type History = { undo: Step[]; redo: Step[] }
type Direction = keyof History
export function fileHistory() {
  const stacks = new Map<string, History>()
  const running = signal(false)
  function forWorkspace(id: string) {
    const stack = stacks.get(id) ?? { undo: [], redo: [] }
    stacks.set(id, stack)
    return stack
  }
  async function run(task: () => Promise<void>) {
    if (running()) {
      throw new Error(tr('Another file operation is still running.'))
    }
    running.set(true)
    try {
      await task()
    } finally {
      running.set(false)
    }
  }
  function start(id: string, first: () => Promise<Step>) {
    return run(async () => {
      const stack = forWorkspace(id)
      const item = await first()
      stack.redo.length = 0
      stack.undo.push(item)
      if (stack.undo.length > 50) {
        stack.undo.shift()
      }
    })
  }
  function replay(id: string, direction: Direction) {
    return run(async () => {
      const stack = forWorkspace(id)
      const item = stack[direction].at(-1)
      if (!item) {
        return
      }
      await item[direction]()
      stack[direction].pop()
      stack[direction === 'undo' ? 'redo' : 'undo'].push(item)
    })
  }
  return {
    running,
    start,
    replay,
    can: (id: string, direction: Direction) => !running() && !!stacks.get(id)?.[direction].length
  }
}
