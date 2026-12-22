import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { openAgentSettingsAction } from '@/components/settings/navigation/open-agent-settings'
import type { NativeChatHostSetup } from './native-chat-host-setup'

export function nativeChatSetupAction(
  kind: string | undefined,
  setup: NativeChatHostSetup | null | undefined,
  t: Translate = translate
): { label: string; primary: true; disabled: boolean; onClick: () => void } | undefined {
  const install = setup?.install
  if (install && kind === 'cliMissing') {
    return {
      label:
        install.phase === 'install'
          ? t('components.native-chat.install.cliInstall', 'Install')
          : t('components.native-chat.install.cliRecheck', 'Check again'),
      primary: true,
      disabled: install.busy,
      onClick: install.run
    }
  }
  if (kind === 'agentCommandNotRunnable') {
    return { ...openAgentSettingsAction(setup?.host, t), primary: true }
  }
  return undefined
}
