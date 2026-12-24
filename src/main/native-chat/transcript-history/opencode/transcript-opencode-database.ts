import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import { prepareOpenCodeWslReaders } from '../../../ai-vault/scanners/opencode/reader-transport/opencode-wsl-runtime-preparation'
import { configureOpenCodeWslReaders } from '../../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-wsl-client'

/** Readers for every listed WSL root; the registry drops any distro left out. */
export async function configureOpenCodeTranscriptWslReaders(
  roots: readonly string[],
  signal: AbortSignal
): Promise<void> {
  const readers = await waitForPromiseWithSignal(prepareOpenCodeWslReaders(roots), signal)
  signal.throwIfAborted()
  configureOpenCodeWslReaders(readers)
}

export async function discoverOpenCodeTranscriptDatabase(
  _sessionId?: string,
  _signal?: AbortSignal,
  _agent?: 'zcode'
): Promise<string | null> {
  return null
}
