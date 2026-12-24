import type { ShellOpenExternalEditorResult } from '../../shared/shell/opening/shell-open-types'
import type { SshTarget } from '../../shared/remote-runtime/ssh/ssh-types'
import type { ExternalEditorLaunchSpec } from './external-editor-launch'

export function resolveRemoteSshEditorLaunchSpec(
  _command: string | undefined,
  _pathValue: string,
  _target: SshTarget,
  _options: { platform?: NodeJS.Platform; fileExists?: (path: string) => boolean } = {}
):
  | { ok: true; launchSpec: ExternalEditorLaunchSpec }
  | Exclude<ShellOpenExternalEditorResult, { ok: true }> {
  return { ok: false, reason: 'remote-editor-unsupported' }
}
