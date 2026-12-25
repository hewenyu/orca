/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { Image, View, signal } from 'nsh'
import { tr } from '../i18n/language'
import { errorText, record } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { Action, Label } from '../ui/controls'
import { editorLabel, externalEditors } from './editors'
import { EditValue } from './EditValue'
import aperture from '../ui/solar-aperture.svg'
import {
  Adjust,
  Group,
  HostToggle,
  Line,
  LinkRow,
  LocalToggle,
  Pick,
  Segments,
  Title,
  Toggle
} from './controls'

function Updates(props: ShellProps) {
  const { app } = props
  const d = app.prefs.device
  const release = app.release
  return (
    <Group title="Updates">
      <View class="flex-row items-center" style={{ minHeight: 47, gap: 14, paddingVertical: 9 }}>
        <Image
          src={aperture}
          style={{ width: 23, height: 23, borderRadius: 5, backgroundColor: 'white' }}
        />
        <Label size={14} weight={500} grow>
          {release.label}
        </Label>
        <If when={release.offered()}>
          {(update) => (
            <Action
              label={tr(update().canInstall ? 'Install on quit' : 'Download')}
              disabled={release.busy()}
              onPress={() => app.run(release.install())}
            />
          )}
        </If>
        <Action
          testID="settings-check"
          label={tr('Check')}
          disabled={release.busy() || release.scheduled()}
          onPress={() => app.run(release.check(true))}
        />
      </View>
      <If when={release.message()}>
        <Label ink="muted-foreground" size={13} lines={5}>
          {release.message()}
        </Label>
      </If>
      <Line
        title="Update behavior"
        description={
          d.choice('updates') === 'off'
            ? 'Check for updates manually.'
            : d.choice('updates') === 'check'
              ? 'Checks in the background and notifies you when an update is ready.'
              : 'Download updates automatically and install them when you quit.'
        }
      >
        <Segments
          id="updates"
          value={d.choice('updates')}
          choices={[
            { value: 'off', label: 'Off' },
            { value: 'check', label: 'Check' },
            { value: 'install', label: 'Install' }
          ]}
          change={(next) => d.choose('updates', next)}
        />
      </Line>
      <Line title="Update delay" description="Days to wait before offering a new release.">
        <Pick
          value={String(d.size('updateDelay'))}
          id="update-delay"
          disabled={d.choice('updates') === 'off'}
          choices={[0, 1, 2, 3, 7, 14, 30].map((days) => ({
            value: String(days),
            label: days ? tr('{{count}} days', { count: days }) : 'No delay'
          }))}
          change={(value) => d.adjust('updateDelay', Number(value))}
        />
      </Line>
    </Group>
  )
}

function CommandLine(props: ShellProps) {
  const { app } = props
  const data = signal<Record<string, unknown>>({})
  const error = signal('')
  const busy = signal(false)
  const installed = () => data().state === 'installed'
  async function run(method: 'getInstallStatus' | 'install' | 'remove') {
    if (busy()) {
      return
    }
    busy.set(true)
    error.set('')
    try {
      const result = await app.client.call(`cli.${method}`)
      if (!record(result)) {
        throw new Error(tr('Command not found'))
      }
      data.set(result)
    } catch (reason) {
      error.set(errorText(reason))
    } finally {
      busy.set(false)
    }
  }
  void run('getInstallStatus')
  return (
    <Group title="Command line">
      <Line
        first
        icon="SquareTerminal"
        title="Command line"
        label={tr('{{command}} in other terminals', {
          command: String(data().commandName ?? 'sunshine')
        })}
        description={String(data().commandPath ?? data().message ?? '')}
      >
        <Action
          testID="settings-cli"
          label={tr(installed() ? 'Uninstall' : 'Install')}
          disabled={busy() || !['installed', 'not_installed'].includes(String(data().state))}
          onPress={() => void run(installed() ? 'remove' : 'install')}
        />
      </Line>
      <If when={error()}>
        <Label ink="destructive" lines={5}>
          {error()}
        </Label>
      </If>
      <If when={!busy() && !installed() && data().state !== 'not_installed'}>
        <Line title={String(data().message ?? data().state ?? 'Unavailable')}>
          <Action label={tr('Retry')} onPress={() => void run('getInstallStatus')} />
        </Line>
      </If>
    </Group>
  )
}

function WorkspaceDefaults(props: ShellProps) {
  const { app } = props
  const config = app.settings
  const folder = signal(false)
  const customize = signal(false)
  const external = signal(false)
  function show() {
    const defaults = config.value('worktreeVisibilityDefaults')
    return record(defaults) && defaults.external === 'show'
  }
  async function saveDir(dir: string) {
    if (!/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(dir) || /[\r\n\0]/.test(dir)) {
      throw new Error(tr('Enter an absolute path.'))
    }
    await config.save({ workspaceDir: dir })
  }
  return (
    <Group title="Workspaces">
      <LinkRow
        first
        title="Workspace folder"
        description={config.text('workspaceDir')}
        icon="Folder"
        id="settings-folder"
        onPress={() => folder.update((v) => !v)}
        summary={tr(config.checked('nestWorkspaces') ? 'Folder per project' : 'One folder')}
      />
      <If when={folder()}>
        <EditValue
          id="settings-workspaceDir"
          value={config.text('workspaceDir')}
          disabled={config.saving('workspaceDir')}
          save={saveDir}
        />
        <HostToggle app={app} first title="Folder per project" name="nestWorkspaces" />
      </If>
      <LinkRow
        title="Worktrees from other tools"
        description="Claude Code, GSD and other locations"
        icon="GitFork"
        id="settings-visibility"
        onPress={() => external.update((v) => !v)}
        summary={tr(show() ? 'All visible' : 'All hidden')}
      />
      <If when={external()}>
        <Toggle
          title="Show external worktrees"
          id="settings-external"
          checked={show()}
          disabled={config.saving('worktreeVisibilityDefaults')}
          onChange={(value) =>
            config.set('worktreeVisibilityDefaults', { external: value ? 'show' : 'hide' })
          }
        />
      </If>
      <LinkRow
        title="Open in"
        description="Apps in a workspace’s Open in menu"
        icon="Monitor"
        id="settings-open-in"
        onPress={() => customize.update((value) => !value)}
        summary={editorLabel(app)}
      />
      <If when={customize()}>
        <Line title="External editor">
          <Pick
            id="settings-external-editor"
            literal
            choices={externalEditors}
            value={app.prefs.device.choice('externalEditor')}
            change={(val) => app.prefs.device.choose('externalEditor', val)}
          />
        </Line>
      </If>
    </Group>
  )
}

export function General(props: ShellProps) {
  const { app } = props
  const advanced = signal(false)
  const d = app.prefs.device
  return (
    <>
      <Title title="General" />
      <Updates app={app} />
      <WorkspaceDefaults app={app} />
      <Group title="Tabs">
        <Line first title="Tab order" description="Cycle through tabs by last use or by position.">
          <Pick
            value={d.choice('tabOrder')}
            id="settings-tab-order"
            choices={[
              { value: 'recent', label: 'Most recent' },
              { value: 'position', label: 'Position' }
            ]}
            change={(v) => d.choose('tabOrder', v)}
          />
        </Line>
        <LocalToggle
          app={app}
          name="previewTabs"
          title="Preview tabs"
          description="Single-click to reuse a preview tab until you edit or pin it."
        />
      </Group>
      <Group title="Editor">
        <LocalToggle
          first
          app={app}
          name="autoSave"
          title="Auto save"
          description="Save edits after a short pause."
        />
        <LocalToggle
          app={app}
          name="formatOnSave"
          title="Format on save"
          description="Use the formatter configured in project settings."
        />
        <LinkRow
          title="Editor and diffs"
          description="Saving, editor, diff and Markdown options"
          icon="CodeXml"
          id="settings-editor"
          onPress={() => advanced.update((v) => !v)}
        />
        <If when={advanced()}>
          <Line title="Font size">
            <Adjust name="editorSize" app={app} reset={14} unit=" px" />
          </Line>
          <Line title="Tab size">
            <Adjust name="tabSize" app={app} />
          </Line>
          <LocalToggle app={app} name="lineNumbers" title="Line numbers" />
          <LocalToggle app={app} name="wrap" title="Word wrap" />
          <LocalToggle app={app} name="indentGuides" title="Indent guides" />
          <LocalToggle app={app} name="autoClose" title="Auto-close brackets" />
          <LocalToggle app={app} name="diffShowWhitespace" title="Show whitespace" />
          <LocalToggle app={app} name="splitDiff" title="Split view" />
        </If>
      </Group>
      <Group title="Confirmations">
        <LocalToggle app={app} first name="confirmPinned" title="Closing a pinned tab" />
        <LocalToggle
          app={app}
          name="confirmRunning"
          title="Closing a running chat or terminal"
          description="Ask before stopping an agent or command that’s still running."
        />
        <LocalToggle app={app} name="confirmWorkspace" title="Deleting a workspace" />
        <LocalToggle app={app} name="confirmChat" title="Deleting a chat" />
      </Group>
      <CommandLine app={app} />
      <Group title="Advanced">
        <Toggle
          id="settings-onboarding"
          first
          title="Onboarding checklist"
          checked={app.prefs.onboarding()}
          onChange={app.prefs.onboarding.set}
        />
        <LinkRow
          id="settings-resources"
          icon="Activity"
          title="Resource manager"
          onPress={() => app.open({ kind: 'resource' })}
        />
      </Group>
    </>
  )
}
