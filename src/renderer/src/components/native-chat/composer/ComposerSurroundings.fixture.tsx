import { useRef } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { StructuredPromptItem } from '../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { NativeChatStructuredPromptCard } from '../prompts/NativeChatStructuredPromptCard'
import { workerDockFixturePane } from '../tools/tasks/dock/worker-dock-pane-fixture'
import {
  FindBar,
  RealComposer,
  Tray,
  goal,
  running
} from '../tools/tasks/dock/worker-dock-stack-fixture'
// Dev-only: everything drawn around the message box, every neighbour on, in main's order.
// Read composer/AGENTS.md before changing the composer or anything above or below it.
type Scene = {
  /** The worker island's list open instead of its folded pill. */
  open?: boolean
  /** A question card stands in for the composer, as a chat's does. */
  question?: boolean
  /** Composer alone. */
  bare?: boolean
  /** The chat's own approval, or its question folded to a strip, in place of the composer. */
  prompt?: 'approval' | 'folded'
  /** Chinese copy. */
  zh?: boolean | 'zh-Hant'
  /** Override which tray rows appear (for 1-row, 2-row, 3-row stack coverage). */
  trayRows?: { tasks?: boolean; goal?: boolean; queue?: boolean }
}

const pending = {
  state: 'pending',
  selectedOptionId: null,
  resolvedAt: null,
  resolvedBy: null
} as const
const approval: StructuredPromptItem = {
  itemId: 'fixture-approval',
  revision: 0,
  sequence: 1,
  observedAt: 1,
  body: {
    kind: 'approval',
    title: 'Run the release script',
    detail: 'pnpm release:notes --draft',
    options: [
      { id: 'allow', label: 'Allow' },
      { id: 'deny', label: 'Deny' }
    ],
    resolution: pending
  }
}
const question: StructuredPromptItem = {
  itemId: 'fixture-question',
  revision: 0,
  sequence: 2,
  observedAt: 1,
  body: {
    kind: 'question',
    question: 'Which change should the release notes lead with?',
    options: [
      { id: 'workers', label: 'Worker reliability' },
      { id: 'composer', label: 'Composer layout' }
    ],
    resolution: pending
  }
}

function PromptCard({ kind }: { kind: 'approval' | 'folded' }) {
  const input = useRef<HTMLTextAreaElement>(null)
  return (
    <NativeChatStructuredPromptCard
      prompt={kind === 'approval' ? approval : question}
      promptResponse={{ holds: () => false, respond: async () => null }}
      onCancel={() => {}}
      shouldFocus={false}
      answerInputRef={input}
    />
  )
}

// Escape folds the chat's question to its strip, as a reader does.
async function foldQuestion(frame: HTMLElement): Promise<void> {
  frame
    .querySelector('[data-native-chat-question-card]')
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await showJumpToLatest(frame)
  // The strip takes focus by keyboard; drop it so no ring or tooltip covers the shot.
  const focused = document.activeElement
  if (focused instanceof HTMLElement) {
    focused.blur()
  }
  await new Promise((resolve) => setTimeout(resolve, 100))
}

// Scrolls a little above the end, so Jump to latest shows while the transcript's last rows stay in view.
async function showJumpToLatest(frame: HTMLElement): Promise<void> {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const transcript = frame.querySelector<HTMLElement>('[data-fixture-transcript]')
  if (transcript) {
    transcript.scrollTop = transcript.scrollHeight - transcript.clientHeight - 32
  }
  await new Promise((resolve) => setTimeout(resolve, 100))
}

function scene(
  width: number,
  { open = false, question = false, bare = false, prompt, zh = false, trayRows }: Scene
) {
  const showTasks = trayRows ? Boolean(trayRows.tasks) : !bare
  const showGoal = trayRows ? Boolean(trayRows.goal) : !bare
  const showQueue = trayRows ? Boolean(trayRows.queue) : !bare
  return defineFixture({
    // Size the pane itself so ComponentFixtureFrame's outer padding does not steal from 320/390/720.
    render: () => (
      <div style={{ width }}>
        {workerDockFixturePane(
          bare ? null : <Tray open={open} rows={running} />,
          question || prompt ? (showQueue ? 'both' : 'question') : showQueue ? 'queue' : undefined,
          {
            goal: showGoal ? goal : undefined,
            find: bare ? undefined : (rootRef) => <FindBar rootRef={rootRef} />,
            queued: 2,
            tasks: showTasks,
            hosted: true,
            dockTranscript: true,
            promptReplacesComposer: true,
            composer: <RealComposer />,
            promptCard: prompt ? <PromptCard kind={prompt} /> : undefined
          }
        )}
      </div>
    ),
    interact: async (frame) => {
      await setRendererUiLanguage(zh === 'zh-Hant' ? 'zh-Hant' : zh ? 'zh' : 'en')
      await (prompt === 'folded' ? foldQuestion(frame) : bare ? undefined : showJumpToLatest(frame))
    }
  })
}

export const default320 = scene(320, {})
export const default390 = scene(390, {})
export const default720 = scene(720, {})
export const open320 = scene(320, { open: true })
export const open390 = scene(390, { open: true })
export const open720 = scene(720, { open: true })
export const question320 = scene(320, { question: true })
export const question390 = scene(390, { question: true })
export const question720 = scene(720, { question: true })
export const bare320 = scene(320, { bare: true })
export const bare390 = scene(390, { bare: true })
export const bare720 = scene(720, { bare: true })
export const approval320 = scene(320, { prompt: 'approval' })
export const approval390 = scene(390, { prompt: 'approval' })
export const approval720 = scene(720, { prompt: 'approval' })
export const folded320 = scene(320, { prompt: 'folded' })
export const folded390 = scene(390, { prompt: 'folded' })
export const folded720 = scene(720, { prompt: 'folded' })
export const zhDefault320 = scene(320, { zh: true })
export const zhDefault390 = scene(390, { zh: true })
export const zhDefault720 = scene(720, { zh: true })
export const zhQuestion390 = scene(390, { question: true, zh: true })
export const zhHantDefault320 = scene(320, { zh: 'zh-Hant' })
export const trayOneRow390 = scene(390, {
  trayRows: { tasks: true }
})
export const trayTwoRows390 = scene(390, {
  trayRows: { tasks: true, queue: true }
})
export const trayThreeRows390 = scene(390, {
  trayRows: { tasks: true, goal: true, queue: true }
})
export const trayThreeRows720 = scene(720, {
  trayRows: { tasks: true, goal: true, queue: true }
})
