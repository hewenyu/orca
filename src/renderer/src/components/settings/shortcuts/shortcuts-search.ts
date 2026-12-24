import { isFloatingWorkspaceKeybindingActionId } from '../../../../../shared/settings/floating-workspace-cohort'
import { KEYBINDING_DEFINITIONS } from '../../../../../shared/keybindings/definitions'
import type { SettingsSearchEntry } from '../search/settings-search'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { localizeKeybindingDefinition } from './keybinding-title-copy'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

export const getTerminalShortcutPolicySearchEntry = createLocalizedCatalog(
  (): SettingsSearchEntry => ({
    title: translate('auto.components.settings.shortcuts.search.d6b5c7dd6d', 'Terminal shortcuts'),
    description: translate(
      'auto.components.settings.shortcuts.search.ebd7d81e1d',
      'Choose who handles a shortcut when both Sunshine and the terminal use it.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.ca6a0c2df7', 'shortcut'),
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.0ecba9aa5f', 'keyboard'),
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.7e3fc707aa', 'terminal'),
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.7f1b38f59a', 'tui'),
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.f1adebbe8c', 'shell'),
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.0f8cb15582', 'agent'),
      ...translateSearchKeyword('auto.components.settings.shortcuts.search.0ecfc47434', 'conflict'),
      ...translateSearchKeyword(
        'auto.components.settings.shortcuts.search.afda131738',
        'orca first'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.shortcuts.search.4811a8264a',
        'terminal first'
      )
    ]
  })
)

const getShortcutDefinitionSearchEntries = createLocalizedCatalog(() =>
  KEYBINDING_DEFINITIONS.map(localizeKeybindingDefinition).map((item) => ({
    actionId: item.id,
    searchEntry: {
      title: item.title,
      description: translate(
        'auto.components.settings.shortcuts.search.groupShortcut',
        '{{value0}} shortcut',
        { value0: item.group }
      ),
      keywords: [...item.searchKeywords]
    }
  }))
)

export function getShortcutsPaneSearchEntries(options?: {
  includeManagedBrowser?: boolean
  includeMobileEmulator?: boolean
  /** Fail-closed: inactive floating actions have no rows, so search must not find them. */
  includeFloatingWorkspace?: boolean
  /** New profiles have no Workspace board, so its shortcut is neither listed nor found. */
  includeWorkspaceBoard?: boolean
}): SettingsSearchEntry[] {
  const embeddedBrowserEnabled = PERSONAL_PHASE1_SURFACES.embeddedBrowser
  const externalTaskIntegrationsEnabled = PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
  const voiceDictationEnabled = PERSONAL_PHASE1_SURFACES.voiceDictation
  const pluginsEnabled = PERSONAL_PHASE1_SURFACES.plugins
  const botsEnabled = PERSONAL_PHASE1_SURFACES.bots
  const includeManagedBrowser = embeddedBrowserEnabled && options?.includeManagedBrowser !== false
  const includeMobileEmulator = embeddedBrowserEnabled && options?.includeMobileEmulator !== false
  const includeFloatingWorkspace = options?.includeFloatingWorkspace === true
  const includeWorkspaceBoard = options?.includeWorkspaceBoard !== false
  return [
    ...getShortcutDefinitionSearchEntries()
      .filter(
        ({ actionId }) =>
          (embeddedBrowserEnabled || !actionId.startsWith('browser.')) &&
          (externalTaskIntegrationsEnabled || actionId !== 'view.tasks') &&
          (voiceDictationEnabled || actionId !== 'voice.dictation') &&
          (pluginsEnabled || actionId !== 'view.plugins') &&
          (botsEnabled || !actionId.startsWith('botItem.')) &&
          (includeManagedBrowser ||
            (actionId !== 'tab.newBrowser' && actionId !== 'tab.newBrowserSplitRight')) &&
          (includeMobileEmulator || actionId !== 'tab.newSimulator') &&
          (includeFloatingWorkspace || !isFloatingWorkspaceKeybindingActionId(actionId)) &&
          (includeWorkspaceBoard || actionId !== 'workspace.openBoard')
      )
      .map(({ searchEntry }) => searchEntry),
    getTerminalShortcutPolicySearchEntry()
  ]
}
