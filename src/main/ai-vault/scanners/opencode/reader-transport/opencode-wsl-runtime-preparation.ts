import type { OpenCodeWslRuntime } from './session-scanner-opencode-wsl-runtime'

export async function prepareOpenCodeWslReaders(
  _distros?: readonly string[] | Set<string>,
  _options?: unknown
): Promise<readonly OpenCodeWslRuntime[]> {
  return []
}
