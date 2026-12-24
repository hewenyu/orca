import { useTranslate } from '@/i18n/use-translate'
import { SettingsRow, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { useWorkspaceCleanupSettingsSearchParts } from './workspace-cleanup-settings-search'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'

/** What cleanup never removes, and whether ignored files also keep a workspace. */
export function WorkspaceCleanupProtectionSection({
  keepIgnoredFiles,
  disabled,
  forceVisible,
  bodyClassName,
  onToggleKeepIgnoredFiles
}: {
  keepIgnoredFiles: boolean
  disabled: boolean
  forceVisible?: boolean
  bodyClassName?: string
  onToggleKeepIgnoredFiles: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const search = useWorkspaceCleanupSettingsSearchParts()
  return (
    <SettingsGroup
      title={t('components.settings.workspaceCleanup.protection.title', 'Protection')}
      bodyClassName={bodyClassName}
    >
      <SettingsRow
        label={t('components.settings.workspaceCleanup.protection.alwaysKeptLabel', 'Always kept')}
        description={
          PERSONAL_PHASE1_SURFACES.bots
            ? t(
                'components.settings.workspaceCleanup.protection.alwaysKeptList',
                'Pinned workspaces, running agents or terminals, unsaved editor changes, uncommitted changes, and unpushed commits (bot workspaces on a named branch keep their branch).'
              )
            : 'Pinned workspaces, running agents or terminals, unsaved editor changes, uncommitted changes, and unpushed commits.'
        }
        control={null}
      />
      <SearchableSetting {...search.keepIgnoredFiles} forceVisible={forceVisible}>
        <SettingsSwitchRow
          label={search.keepIgnoredFiles.title}
          description={search.keepIgnoredFiles.description}
          checked={keepIgnoredFiles}
          disabled={disabled}
          onChange={onToggleKeepIgnoredFiles}
        />
      </SearchableSetting>
    </SettingsGroup>
  )
}
