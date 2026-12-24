import { useMemo } from 'react'
import { useAppStore } from '@/store/index'
import { usePluginNewFiles } from '@/store/plugins/file-creation/plugin-new-files'
import { withPluginNewFileMenuOptions, type TabCreateMenuOption } from './tab-create-menu-options'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

type PluginNewFileMenuResult = {
  menuOptions: TabCreateMenuOption[]
  onSelectMenuOption: (option: TabCreateMenuOption) => void
}

function useActivePluginNewFileMenuOptions(
  menuOptions: TabCreateMenuOption[],
  onSelectMenuOption: (option: TabCreateMenuOption) => void,
  groupId: string
): PluginNewFileMenuResult {
  const newFiles = usePluginNewFiles()
  const options = useMemo(
    () =>
      newFiles.length === 0 ? menuOptions : withPluginNewFileMenuOptions(menuOptions, newFiles),
    [menuOptions, newFiles]
  )
  if (newFiles.length === 0) {
    return { menuOptions, onSelectMenuOption }
  }
  return {
    menuOptions: options,
    onSelectMenuOption: (option) => {
      if (option.kind !== 'new-plugin-file') {
        onSelectMenuOption(option)
        return
      }
      if (option.pluginNewFile) {
        void useAppStore
          .getState()
          .openNewPluginFileInActiveWorkspace(option.pluginNewFile, groupId)
      }
    }
  }
}

function useDisabledPluginNewFileMenuOptions(
  menuOptions: TabCreateMenuOption[],
  onSelectMenuOption: (option: TabCreateMenuOption) => void
): PluginNewFileMenuResult {
  return { menuOptions, onSelectMenuOption }
}

/** The + menu's searchable options with enabled plugins' new files, and a select handler that
 *  creates those files itself and hands every other option on. */
export const usePluginNewFileMenuOptions: (
  menuOptions: TabCreateMenuOption[],
  onSelectMenuOption: (option: TabCreateMenuOption) => void,
  groupId: string
) => PluginNewFileMenuResult = PERSONAL_PHASE1_SURFACES.plugins
  ? useActivePluginNewFileMenuOptions
  : useDisabledPluginNewFileMenuOptions
