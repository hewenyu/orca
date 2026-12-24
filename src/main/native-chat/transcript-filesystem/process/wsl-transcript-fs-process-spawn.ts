import type { ChildProcess } from 'node:child_process'

export function forkWslTranscriptFsProcess(): ChildProcess {
  throw new Error('WSL transcript filesystem process is unavailable on macOS')
}
