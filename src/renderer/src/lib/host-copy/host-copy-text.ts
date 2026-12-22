import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  DESKTOP_HOST_COPY as HOST_COPY,
  hostCopyStatusRowCode
} from '../../../../shared/host-copy/host-copy'
import type { SkillDiscoverySource } from '../../../../shared/skills/discovery/skills'

/** A host's fixed sentence in the UI language; any other text is shown as the host sent it. */
export function hostCopyMessageText(message: string, t: Translate = translate): string {
  switch (message) {
    case HOST_COPY.transcriptUnavailable:
      return t('hostCopy.transcriptUnavailable', HOST_COPY.transcriptUnavailable)
    case HOST_COPY.mcpServerRemoved:
      return t('hostCopy.mcpServerRemoved', HOST_COPY.mcpServerRemoved)
    case HOST_COPY.commandNotStarted:
      return t('hostCopy.commandNotStarted', HOST_COPY.commandNotStarted)
    default:
      return message
  }
}

/** Localized Git status, falling back to the command output. */
export function hostCopyCodedText(
  code: string | undefined,
  english: string,
  t: Translate = translate
): string {
  switch (code) {
    case 'gitAmInProgress':
      return t('hostCopy.gitAmInProgress', HOST_COPY.gitAmInProgress)
    case 'noMergeInProgress':
      return t('hostCopy.noMergeInProgress', HOST_COPY.noMergeInProgress)
    case 'rebaseStateChanged':
      return t('hostCopy.rebaseStateChanged', HOST_COPY.rebaseStateChanged)
    case undefined:
    default:
      return english
  }
}

/** A status row's fixed sentence in the UI language; null for any other row, which keeps the host's text. */
export function hostCopyStatusRowText(
  row: { text: string; tone?: string; providerFrame?: unknown },
  t: Translate = translate
): string | null {
  switch (hostCopyStatusRowCode(row)) {
    case 'claudeUnrenderableContent':
      return t('hostCopy.claudeUnrenderableContent', HOST_COPY.claudeUnrenderableContent)
    case 'piDialogTooLarge':
      return t('hostCopy.piDialogTooLarge', HOST_COPY.piDialogTooLarge)
    case null:
      return null
  }
}

function param(source: SkillDiscoverySource, name: string): string | null {
  const value = source.labelParams?.[name]
  return typeof value === 'string' ? value : null
}

/** The source label in the UI language; an unknown code or a missing param keeps the host's English. */
export function skillSourceLabelText(
  source: SkillDiscoverySource,
  t: Translate = translate
): string {
  switch (source.labelCode) {
    case 'skillSourceRepo': {
      const name = param(source, 'name')
      return name === null
        ? source.label
        : t('hostCopy.skillSourceRepo', HOST_COPY.skillSourceRepo, { name })
    }
    case 'skillSourceClaudePlugin': {
      const plugin = param(source, 'plugin')
      return plugin === null
        ? source.label
        : t('hostCopy.skillSourceClaudePlugin', HOST_COPY.skillSourceClaudePlugin, { plugin })
    }
    case 'skillSourceAntigravityPlugin': {
      const plugin = param(source, 'plugin')
      return plugin === null
        ? source.label
        : t('hostCopy.skillSourceAntigravityPlugin', HOST_COPY.skillSourceAntigravityPlugin, {
            plugin
          })
    }
    case 'skillSourceClaudePlugins':
      return t('hostCopy.skillSourceClaudePlugins', HOST_COPY.skillSourceClaudePlugins)
    case undefined:
      return source.label
  }
  // A newer host's code this reader doesn't know.
  return source.label
}

/** English source label → UI-language label, for skills, which carry only their source's English label. */
export function skillSourceLabelsByEnglish(
  sources: readonly SkillDiscoverySource[] | undefined,
  t: Translate = translate
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>()
  for (const source of sources ?? []) {
    if (source.labelCode) {
      labels.set(source.label, skillSourceLabelText(source, t))
    }
  }
  return labels
}
