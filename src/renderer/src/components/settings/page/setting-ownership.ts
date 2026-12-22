import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type SettingOwnership =
  | 'client-default'
  | 'host-override'
  | 'host-collection'
  | 'project-host-setup'
  | 'provider-host'

type SettingOwnershipSummary = {
  ownership: SettingOwnership
  label: string
  description: string
}

function buildSummaries(t: Translate = translate): Record<string, SettingOwnershipSummary> {
  return {
    sourceControlAiDefaults: {
      ownership: 'client-default',
      label: t('auto.components.settings.settingOwnership.clientDefault', 'Client default'),
      description: t(
        'auto.components.settings.settingOwnership.sourceControlAiDefaults',
        'Use these recipes, prompts and review defaults for local projects.'
      )
    },
    repositorySourceControlAi: {
      ownership: 'project-host-setup',
      label: t(
        'auto.components.settings.settingOwnership.projectOnThisHost',
        'Project on this host'
      ),
      description: t(
        'auto.components.settings.settingOwnership.repositorySourceControlAi',
        'This project inherits Source Control AI defaults from this device until you override them.'
      )
    },
    agentLaunchDefaults: {
      ownership: 'host-collection',
      label: t('auto.components.settings.settingOwnership.providerHost', 'Provider host'),
      description: t(
        'auto.components.settings.settingOwnership.agentLaunchDefaults',
        'This device stores agent defaults, commands, arguments and launch variables.'
      )
    },
    terminalQuickCommands: {
      ownership: 'host-collection',
      label: t(
        'auto.components.settings.settingOwnership.hostCollectionProjectScopes',
        'Command scope'
      ),
      description: t(
        'auto.components.settings.settingOwnership.terminalQuickCommandHostCollections',
        'Save commands on this device for one project or all projects.'
      )
    },
    workspaceDirectory: {
      ownership: 'host-override',
      label: t('auto.components.settings.settingOwnership.hostOverride', 'Host override'),
      description: t(
        'auto.components.settings.settingOwnership.workspaceDirectory',
        'The client default is inherited until a host needs its own worktree directory.'
      )
    },
    providerAccounts: {
      ownership: 'provider-host',
      label: t('auto.components.settings.settingOwnership.providerHost', 'Provider host'),
      description: t(
        'auto.components.settings.settingOwnership.providerAccounts',
        'The host that manages each integration stores its credentials and checks its accounts.'
      )
    }
  }
}

const SUMMARY_KEYS = [
  'sourceControlAiDefaults',
  'repositorySourceControlAi',
  'agentLaunchDefaults',
  'terminalQuickCommands',
  'workspaceDirectory',
  'providerAccounts'
] as const

export type SettingOwnershipKey = (typeof SUMMARY_KEYS)[number]

export function getSettingOwnershipSummary(
  key: SettingOwnershipKey,
  t?: Translate
): SettingOwnershipSummary {
  return buildSummaries(t)[key]
}
