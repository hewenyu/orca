/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Scroll, computed, signal, token } from 'nsh'
import { Button, Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { searchTerminalQuickCommands } from '../../../src/shared/terminal/quick-commands/terminal-quick-command-search'
import {
  getTerminalQuickCommandBody,
  isTerminalAgentQuickCommand,
  isTerminalQuickCommandComplete,
  MAX_QUICK_COMMAND_LABEL_LENGTH,
  MAX_QUICK_COMMAND_TERMINAL_TEXT_LENGTH
} from '../../../src/shared/terminal/quick-commands/terminal-quick-commands'
import { isSupportedPersonalTuiAgent } from '../../../src/shared/personal/phase1-surface-policy'
import type { ShellProps } from '../shell/desktop'
import { agentNames, type Agent } from '../workspaces/agents'
import { providers } from '../chat/open'
import { Action, Label, Row, Tool, Geist, Icon } from '../ui/controls'
import { Field, Frame } from '../ui/dialog'
import { errorText } from '../shell/catalog'
import { commands, dispatch, type Command, type Target } from './commands'

type Props = ShellProps & { target: Target }
function Edit(
  props: Props & { command?: Command; save: (command: Command) => void; cancel: () => void }
) {
  const { app, command } = props
  const id = command?.id ?? crypto.randomUUID()
  const label = signal(command?.label ?? '')
  const body = signal(command ? getTerminalQuickCommandBody(command) : '')
  const agent = signal<Agent | undefined>(
    command && isTerminalAgentQuickCommand(command) && isSupportedPersonalTuiAgent(command.agent)
      ? command.agent
      : undefined
  )
  const repo = signal(command?.scope?.type === 'repo')
  const enter = signal(
    command && !isTerminalAgentQuickCommand(command) ? command.appendEnter : true
  )
  const long = computed(
    () =>
      label().length > MAX_QUICK_COMMAND_LABEL_LENGTH ||
      (!agent() && body().length > MAX_QUICK_COMMAND_TERMINAL_TEXT_LENGTH)
  )
  function save() {
    const repoId = app.catalog.active()?.repoId
    const scope = repo() && repoId ? { type: 'repo' as const, repoId } : { type: 'global' as const }
    const base = { id, label: label().trim(), scope }
    const provider = agent()
    props.save(
      provider
        ? { ...base, action: 'agent-prompt', agent: provider, prompt: body() }
        : { ...base, action: 'terminal-command', command: body(), appendEnter: enter() }
    )
  }
  return (
    <View style={{ gap: 10 }}>
      <Field
        label={tr('Name')}
        testID="command-label"
        value={label}
        autoFocus
        placeholder={tr('Command name')}
      />
      <Row
        icon={agent() ? 'MessageSquare' : 'SquareTerminal'}
        testID="command-kind"
        label={agent() ? agentNames[agent()!] : tr('Terminal command')}
        shortcut="⌄"
        onPress={() =>
          app.run(
            Menu.popup([
              {
                label: tr('Terminal command'),
                checked: !agent(),
                onSelect: () => agent.set(undefined)
              },
              ...providers.map((p) => ({
                label: agentNames[p],
                checked: agent() === p,
                onSelect: () => agent.set(p)
              }))
            ])
          )
        }
      />
      <Input
        testID="command-body"
        value={body()}
        multiline
        submitBehavior="newline"
        placeholder={agent() ? tr('Prompt') : tr('Shell command')}
        onChange={(e) => body.set(e.value)}
        style={{
          fontFamily: 'monospace',
          fontSize: 13,
          height: 106,
          color: token('foreground'),
          placeholderColor: token('muted-foreground'),
          backgroundColor: token('background'),
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 7,
          padding: 9
        }}
      />
      <If when={long()}>
        <Label size={12} ink="destructive">
          {tr('Shorten the name or command before saving.')}
        </Label>
      </If>
      <If when={!app.floating()}>
        <Row
          testID="command-scope"
          icon={repo() ? 'SquareCheck' : 'Square'}
          label={tr('Only in {{project}}', {
            project: app.catalog.project()?.displayName || tr('this project')
          })}
          onPress={() => repo.update((v) => !v)}
        />
      </If>
      <If when={!agent()}>
        <Row
          testID="command-enter"
          icon={enter() ? 'SquareCheck' : 'Square'}
          label={tr('Press Enter when inserted in a pane')}
          onPress={() => enter.update((v) => !v)}
        />
      </If>
      <View class="flex-row justify-end gap-2">
        <Action label={tr('Back')} onPress={props.cancel} disabled={app.busy()} />
        <Action
          primary
          testID="save-command"
          label={tr('Save')}
          onPress={save}
          disabled={app.busy() || !body().trim() || !label().trim() || long()}
        />
      </View>
    </View>
  )
}
export function QuickCommands(props: Props) {
  const { app, target } = props
  const rows = signal<Command[]>([])
  const editing = signal<Command | null | undefined>()
  const removing = signal('')
  const query = signal('')
  const error = signal('')
  const filtered = computed(() => searchTerminalQuickCommands(rows(), query()))
  async function run(task: () => Promise<void>) {
    if (app.busy()) {
      return
    }
    app.busy.set(true)
    error.set('')
    try {
      await task()
    } catch (reason) {
      error.set(errorText(reason))
    } finally {
      app.busy.set(false)
    }
  }
  function update(mutation?: Parameters<typeof commands>[2]) {
    void run(async () => {
      rows.set(await commands(app, target, mutation))
      editing.set(undefined)
      removing.set('')
      query.set('')
    })
  }
  function launch(command: Command, insert = false) {
    if (target.manage) {
      edit(command)
      return
    }
    const current = app.surface()
    void run(async () => {
      await dispatch(app, target, command, insert)
      if (app.surface() === current) {
        app.surface.set(null)
      }
    })
  }
  function edit(value: Command | null | undefined) {
    error.set('')
    removing.set('')
    editing.set(value)
  }
  update()
  return (
    <Frame
      app={app}
      title={
        editing() === undefined
          ? tr('Quick Commands')
          : editing()
            ? tr('Edit command')
            : tr('New command')
      }
      error={error()}
      width={522}
    >
      <If
        when={editing() !== undefined}
        else={
          <View style={{ gap: 12 }}>
            <View class="flex-row items-center gap-2">
              <Input
                autoFocus
                testID="command-search"
                value={query()}
                placeholder={tr('Search commands')}
                onChange={(e) => query.set(e.value)}
                style={{
                  height: 33,
                  fontFamily: Geist,
                  fontSize: 13,
                  borderRadius: 7,
                  borderWidth: 1,
                  borderColor: token('border'),
                  backgroundColor: token('background'),
                  color: token('foreground'),
                  placeholderColor: token('muted-foreground'),
                  paddingHorizontal: 10,
                  flex: 1
                }}
              />
              <Action
                testID="add-command"
                label={tr('New command')}
                onPress={() => edit(null)}
                disabled={app.busy()}
              />
            </View>
            <Scroll style={{ maxHeight: 300 }}>
              <If when={!filtered().length}>
                <View class="items-center justify-center" style={{ height: 90, gap: 8 }}>
                  <Icon name="Zap" size={18} />
                  <Label size={13} ink="muted-foreground">
                    {app.busy()
                      ? tr('Loading…')
                      : query()
                        ? tr('No matches')
                        : tr('No quick commands yet')}
                  </Label>
                </View>
              </If>
              <Each of={filtered()} key={(cmd) => cmd.id}>
                {(cmd, i) => (
                  <View class="flex-row items-center gap-1" style={{ paddingVertical: 4 }}>
                    <Button
                      class="flex-1 flex-row items-center gap-2"
                      testID={`run-command-${i()}`}
                      style={{ padding: 7, borderRadius: 6, minWidth: 0 }}
                      hoverStyle={{ backgroundColor: token('hover') }}
                      disabled={
                        app.busy() || (!target.manage && !isTerminalQuickCommandComplete(cmd()))
                      }
                      onPress={() => launch(cmd())}
                    >
                      <Icon
                        name={
                          target.manage
                            ? 'Pencil'
                            : isTerminalAgentQuickCommand(cmd())
                              ? 'MessageSquare'
                              : 'Play'
                        }
                        ink="foreground"
                      />
                      <View class="flex-1">
                        <Label weight={500}>{cmd().label || 'Untitled'}</Label>
                        <Label size={12} ink="muted-foreground">
                          {getTerminalQuickCommandBody(cmd())}
                        </Label>
                      </View>
                    </Button>
                    <If
                      when={removing() === cmd().id}
                      else={
                        <View class="flex-row items-center">
                          <If when={target.insert && !isTerminalAgentQuickCommand(cmd())}>
                            <Tool
                              testID={`insert-command-${i()}`}
                              name="ArrowDownToLine"
                              label={tr('Insert into this pane')}
                              disabled={
                                app.busy() ||
                                (!target.manage && !isTerminalQuickCommandComplete(cmd()))
                              }
                              onPress={() => launch(cmd(), true)}
                            />
                          </If>
                          <Tool
                            name="Pencil"
                            label={tr('Edit')}
                            testID={`edit-command-${i()}`}
                            disabled={app.busy()}
                            onPress={() => edit(cmd())}
                          />
                          <Tool
                            name="Trash2"
                            label={tr('Delete')}
                            testID={`delete-command-${i()}`}
                            disabled={app.busy()}
                            onPress={() => removing.set(cmd().id)}
                          />
                        </View>
                      }
                    >
                      <Action
                        variant="ghost"
                        label={tr('Cancel')}
                        onPress={() => removing.set('')}
                      />
                      <Action
                        danger
                        testID="delete-command"
                        label={tr('Delete')}
                        disabled={app.busy()}
                        onPress={() => update({ type: 'delete', id: cmd().id })}
                      />
                    </If>
                  </View>
                )}
              </Each>
            </Scroll>
            <Label size={12} ink="muted-foreground" lines={2}>
              {tr('Select a command to run it in a new terminal tab.')}
            </Label>
          </View>
        }
      >
        <Edit
          app={app}
          target={target}
          command={editing() ?? undefined}
          save={(command) => update({ type: 'upsert', command })}
          cancel={() => edit(undefined)}
        />
      </If>
    </Frame>
  )
}
