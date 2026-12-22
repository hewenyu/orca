import { CircleHelp, Info } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import {
  getClaudeSubagentNavigationTitle,
  getClaudeSubagentNavigationDescription,
  getClaudeSubagentNavigationHelpLabel,
  getClaudeSubagentNavigationHelpTooltip,
  getClaudeSubagentNavigationPolicyTitle,
  getClaudeSubagentNavigationPolicyBody
} from './behavior/claude-subagent-navigation-copy'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { translateLocalExecutionHostLabel } from '../../../runtime/hosts/display/execution-host-label'
import { AgentAwakeSetting } from './behavior/AgentAwakeSetting'
import { KeepScreenOnSetting } from './behavior/KeepScreenOnSetting'
import { AgentCacheTimerSection } from './behavior/AgentCacheTimerSection'
import { AgentRuntimeSetting } from './runtime/AgentRuntimeSetting'
import { CodexTerminalServerIsolationSetting } from './runtime/CodexTerminalServerIsolationSetting'
import { DeleteAgentHistoryWithWorkspaceSetting } from './behavior/DeleteAgentHistoryWithWorkspaceSetting'
import {
  getAgentGeneratedTabTitlesDescription,
  getAgentGeneratedTabTitlesTitle
} from './behavior/agent-generated-tab-title-copy'
import {
  getAgentStatusHooksDescription,
  getAgentStatusHooksTitle
} from './behavior/agent-status-hooks-copy'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { AgentLaunchSettingsSection } from './launch/AgentLaunchSettingsSection'
import {
  AgentPermissionsSetting,
  type AgentPermissionsSettingProps
} from './permissions/AgentPermissionsSetting'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { useTranslate } from '@/i18n/use-translate'
import { AgentWorkspaceTrustSetting } from './behavior/AgentWorkspaceTrustSetting'

type AgentSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

type AgentsPaneProps = AgentSettingProps & {
  /** Host whose agent launch settings and detected agents the pane shows. */
  hostScope: SettingsHostScope
  /** Settings > Agents only; the New Workspace composer's Agents dialog leaves out this destructive switch. */
  showDeleteAgentHistory?: boolean
  wslSupportedPlatform?: boolean
  wslAvailable?: boolean
  wslDistros?: string[]
  wslCapabilitiesLoading?: boolean
}

export function AgentsPane({
  settings,
  updateSettings,
  hostScope,
  showDeleteAgentHistory = false,
  wslSupportedPlatform,
  wslAvailable,
  wslDistros,
  wslCapabilitiesLoading
}: AgentsPaneProps): React.JSX.Element {
  return (
    <div className="space-y-10">
      <AgentLaunchSettingsSection
        settings={settings}
        updateSettings={updateSettings}
        hostScope={hostScope}
        renderPermissions={renderAgentPermissions}
      />
      {showDeleteAgentHistory && !isPairedWebClientWindow() ? (
        <SettingsGroup>
          <DeleteAgentHistoryWithWorkspaceSetting settings={settings} hostScope={hostScope} />
        </SettingsGroup>
      ) : null}
      <SettingsGroup title={translateLocalExecutionHostLabel()}>
        <AgentRuntimeSetting
          settings={settings}
          updateSettings={updateSettings}
          refresh={() =>
            useAppStore
              .getState()
              .refreshDetectedAgents(undefined, { wakeWslDistro: true, userInitiated: true })
          }
          wslSupportedPlatform={wslSupportedPlatform}
          wslAvailable={wslAvailable}
          wslDistros={wslDistros}
          wslCapabilitiesLoading={wslCapabilitiesLoading}
        />
        <AgentStatusHooksSetting settings={settings} updateSettings={updateSettings} />
        <ClaudeSubagentNavigationSetting
          settings={settings}
          updateSettings={updateSettings}
          hostScope={hostScope}
        />
        {!isPairedWebClientWindow() ? (
          <>
            <AgentWorkspaceTrustSetting settings={settings} updateSettings={updateSettings} />
            <CodexTerminalServerIsolationSetting
              settings={settings}
              updateSettings={updateSettings}
            />
          </>
        ) : null}
        <AgentGeneratedTabTitlesSetting settings={settings} updateSettings={updateSettings} />
        {!isPairedWebClientWindow() ? (
          <>
            <AgentAwakeSetting settings={settings} updateSettings={updateSettings} />
            <KeepScreenOnSetting settings={settings} updateSettings={updateSettings} />
          </>
        ) : null}
      </SettingsGroup>
      <AgentCacheTimerSection settings={settings} updateSettings={updateSettings} />
    </div>
  )
}

function renderAgentPermissions(props: AgentPermissionsSettingProps): React.ReactNode {
  return <AgentPermissionsSetting {...props} />
}

function AgentStatusHooksSetting({ settings, updateSettings }: AgentSettingProps) {
  const t = useTranslate()
  const enabled = settings.agentStatusHooksEnabled === true
  return (
    <SettingsSwitchRow
      label={getAgentStatusHooksTitle(t)}
      description={getAgentStatusHooksDescription(t)}
      checked={enabled}
      onChange={() => updateSettings({ agentStatusHooksEnabled: !enabled })}
      ariaLabel={getAgentStatusHooksTitle(t)}
    />
  )
}

export function ClaudeSubagentNavigationSetting({
  settings,
  updateSettings,
  hostScope
}: AgentSettingProps & { hostScope: SettingsHostScope }): React.JSX.Element {
  const t = useTranslate()
  const [policyBlocked, setPolicyBlocked] = useState(false)
  const targetKind = hostScope.target.kind
  const targetEnvironmentId =
    hostScope.target.kind === 'environment' ? hostScope.target.environmentId : undefined
  const hostAvailable = hostScope.available
  const configuredClaudeDir = settings.agentDefaultEnv?.claude?.CLAUDE_CONFIG_DIR

  useEffect(() => {
    setPolicyBlocked(false)
    if (!hostAvailable) {
      return
    }
    const target =
      targetKind === 'environment' && targetEnvironmentId
        ? ({ kind: 'environment', environmentId: targetEnvironmentId } as const)
        : ({ kind: 'local' } as const)
    let active = true
    void callRuntimeRpc<{ blocked: boolean }>(target, 'agentHooks.getClaudeSideloadPolicy', null)
      .then((result) => {
        if (active) {
          setPolicyBlocked(result.blocked === true)
        }
      })
      .catch(() => {
        if (active) {
          setPolicyBlocked(false)
        }
      })
    return () => {
      active = false
    }
  }, [targetKind, targetEnvironmentId, hostAvailable, configuredClaudeDir])

  const title = getClaudeSubagentNavigationTitle(t)
  return (
    <SettingsSwitchRow
      label={title}
      description={getClaudeSubagentNavigationDescription(t)}
      labelAccessory={
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={getClaudeSubagentNavigationHelpLabel(t)}
              className="grid size-4 place-items-center rounded text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <CircleHelp className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6} className="max-w-xs">
            {getClaudeSubagentNavigationHelpTooltip(t)}
          </TooltipContent>
        </Tooltip>
      }
      note={
        policyBlocked ? (
          <div
            role="note"
            className="mt-2.5 flex w-fit max-w-full items-start gap-2 rounded-md border border-border/70 bg-muted/35 px-3 py-2 text-xs text-muted-foreground"
          >
            <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <strong className="font-medium text-foreground">
                {getClaudeSubagentNavigationPolicyTitle(t)}
              </strong>{' '}
              {getClaudeSubagentNavigationPolicyBody(t)}
            </span>
          </div>
        ) : null
      }
      checked={settings.claudeSubagentNavigationEnabled !== false}
      onChange={() =>
        updateSettings({
          claudeSubagentNavigationEnabled: settings.claudeSubagentNavigationEnabled === false
        })
      }
      ariaLabel={title}
    />
  )
}

function AgentGeneratedTabTitlesSetting({ settings, updateSettings }: AgentSettingProps) {
  const t = useTranslate()
  const enabled = settings.tabAutoGenerateTitle === true
  return (
    <SettingsSwitchRow
      label={getAgentGeneratedTabTitlesTitle(t)}
      description={getAgentGeneratedTabTitlesDescription(t)}
      checked={enabled}
      onChange={() => updateSettings({ tabAutoGenerateTitle: !enabled })}
      ariaLabel={getAgentGeneratedTabTitlesTitle(t)}
    />
  )
}
