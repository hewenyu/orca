import { tr } from '../i18n/language'
import { projectChoices } from '../folders/projects'
/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, signal, computed, effect, keymap, cleanup, token } from 'nsh'
import { Button, Input } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { Geist, Icon, Label, Tool } from '../ui/controls'
import { Field, Frame, operation } from '../ui/dialog'
import { record, type Project, type Workspace } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { CreateOptions } from './CreateOptions'
import { workspaceSetup, ReviewSetup } from './Setup'
import { readPresets, type SparsePreset } from './presets'
import { Badge } from './Sidebar'
import { defaultAgent, disabled } from '../settings/agents'
import { AgentMark } from '../ui/AgentMark'
import { installedAgents, agentNames, type Agent } from './agents'
import {
  createWorkspace,
  randomName,
  sources,
  createArgs,
  shortRef,
  references,
  type Source
} from './create-source'

const selection = {
  height: 36,
  flexDirection: 'row',
  alignItems: 'center',
  borderRadius: 8,
  borderWidth: 1,
  paddingHorizontal: 10,
  gap: 8
} as const
export function CreateWorkspace(props: ShellProps & { project: Project; parent?: Workspace }) {
  const { app } = props
  const project = signal(props.project)
  const git = computed(() => project().kind === 'git')
  const op = operation(app)
  const name = signal('')
  const base = signal('')
  const defaultRef = signal('')
  const hooks = signal<boolean>()
  const setup = workspaceSetup(app)
  const presets = signal<SparsePreset[]>([])
  const sparse = signal('')
  const comment = signal('')
  const more = signal(false)
  const agents = signal<Agent[]>([])
  const agent = signal<Agent>()
  const source = signal<Source>('smart')
  const candidate = randomName()
  const manual = signal(false)
  const invalid = () => !name().trim() && (!git() || source() === 'issue' || source() === 'branch')
  let previous = '',
    mutationId = ''
  effect(() => {
    const id = project().id
    const controller = new AbortController()
    agent.set(undefined)
    agents.set([])
    base.set('')
    source.set('smart')
    hooks.set(undefined)
    sparse.set('')
    presets.set([])
    defaultRef.set('')
    manual.set(false)
    app.run(
      installedAgents(app, project().groupId ? undefined : id).then((list) => {
        if (!controller.signal.aborted) {
          agents.set(list.filter((id) => !disabled(app, id)))
          const selected = defaultAgent(app)
          agent.set(
            selected && list.includes(selected) && !disabled(app, selected) ? selected : undefined
          )
        }
      })
    )
    if (git()) {
      void readPresets(app.client, id, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) {
            presets.set(items)
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            app.fail(error)
          }
        })
      void app.client
        .call('repo.baseRefDefault', { repo: `id:${id}` }, 15000, controller.signal)
        .then((result) => {
          if (
            !controller.signal.aborted &&
            record(result) &&
            typeof result.defaultBaseRef === 'string'
          ) {
            defaultRef.set(result.defaultBaseRef)
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            op.error.set(e.message)
          }
        })
    }
    return () => controller.abort()
  })
  function submit() {
    if (invalid()) {
      return
    }
    op.run(async () => {
      const chosen = project()
      const mode = source(),
        text = name().trim()
      const bases = mode === 'branch' ? await references(app, chosen.id, text) : []
      const repo = `id:${chosen.id}`
      const preset = presets().find((item) => item.id === sparse())
      const args =
        chosen.kind === 'git' ? createArgs(mode, text, base(), bases, candidate) : undefined
      const request = {
        repo,
        ...(args ?? { name: text, displayName: text }),
        ...(args && preset
          ? { sparseCheckout: { presetId: preset.id, directories: preset.directories } }
          : {}),
        ...(props.parent
          ? { parentWorktree: `id:${props.parent.id}`, matchFolderWorkspaces: true }
          : {}),
        ...(args
          ? await setup.check(repo, args.baseBranch, mode === 'branch', hooks())
          : { runHooks: hooks() === true }),
        comment: comment().trim() || undefined,
        startupAgent: agent(),
        createdWithAgent: agent()
      }
      const signature = JSON.stringify(request)
      if (previous !== signature) {
        previous = signature
        mutationId = crypto.randomUUID()
      }
      await createWorkspace(app, chosen, text, request, mutationId)
      if (more()) {
        app.open({ kind: 'tree', project: chosen, parent: props.parent })
      }
    })
  }
  cleanup(keymap.bind('mod+enter', submit, { when: 'always' }))
  function chooseProject() {
    app.run(
      Menu.popup(
        projectChoices(app.catalog.projects(), props.parent?.repoId).map((p) => ({
          label: p.displayName,
          checked: p.id === project().id,
          onSelect: () => project.set(p)
        }))
      )
    )
  }
  async function chooseRef(branch: boolean) {
    const chosen = project()
    const refs = await references(app, chosen.id, branch ? name().trim() : '')
    if (chosen !== project()) {
      return
    }
    const items = refs.filter((ref) => !branch || /^refs\/(heads|remotes)\//.test(ref)).slice(0, 75)
    if (!items.length && branch) {
      app.toast(tr('No matching branches.'))
      return
    }
    await Menu.popup([
      ...items.map((ref) => ({
        label: shortRef(ref),
        checked: shortRef(ref) === (branch ? name() : shortRef(base() || defaultRef())),
        onSelect: () => {
          if (branch) {
            name.set(shortRef(ref))
          } else {
            base.set(ref)
            manual.set(false)
          }
        }
      })),
      ...(branch
        ? []
        : [
            { label: tr('Enter a ref…'), onSelect: () => manual.set(true) },
            {
              label: tr('Use default'),
              onSelect: () => {
                base.set('')
                manual.set(false)
              }
            }
          ])
    ])
  }
  const box = () => ({
    ...selection,
    borderColor: token('border'),
    backgroundColor: token('background')
  })
  return (
    <If
      when={setup.prompt()}
      else={
        <Frame
          app={app}
          title={git() ? tr('Create worktree') : tr('Create workspace')}
          error={op.error()}
        >
          <CreateOptions
            app={app}
            git={git()}
            grouped={!!project().groupId}
            invalid={invalid()}
            presets={presets()}
            sparse={sparse}
            hooks={hooks}
            comment={comment}
            more={more}
            submit={submit}
          >
            <If when={props.parent}>
              <Label ink="muted-foreground" size={12}>
                {tr('Attach to {{name}}', { name: props.parent?.displayName ?? '' })}
              </Label>
            </If>
            <View style={{ gap: 4, marginTop: 5 }}>
              <View class="flex-row items-center">
                <Label grow ink="muted-foreground" size={12} weight={500}>
                  {tr('Project')}
                </Label>
                <Tool
                  name="FolderPlus"
                  size={12}
                  side={20}
                  label={tr('Add project')}
                  onPress={() => app.open({ kind: 'add' })}
                />
              </View>
              <Button style={box()} onPress={chooseProject}>
                <Badge project={project()} />
                <Label grow>{project().displayName}</Label>
                <Icon name="ChevronDown" />
              </Button>
            </View>
            <If
              when={git()}
              else={
                <Field
                  label={tr('Workspace name')}
                  testID="workspace-name"
                  value={name}
                  autoFocus
                  submit={submit}
                />
              }
            >
              <View style={{ gap: 5 }}>
                <View class="flex-row items-center" style={{ height: 24 }}>
                  <Label weight={500} grow size={12} ink="muted-foreground">
                    {tr('Create From [Optional]')}
                  </Label>
                  <Button
                    class="flex-row items-center gap-1"
                    testID="base-selector"
                    style={{
                      height: 24,
                      maxWidth: 200,
                      borderWidth: 1,
                      borderRadius: 8,
                      paddingHorizontal: 7,
                      borderColor: token('border')
                    }}
                    onPress={() => app.run(chooseRef(false))}
                  >
                    <Icon name="GitBranch" size={11} />
                    <Label size={11} ink="muted-foreground">
                      {shortRef(base() || defaultRef()) || 'Default'}
                    </Label>
                    <Icon name="ChevronDown" size={10} />
                  </Button>
                </View>
                <If when={manual()}>
                  <Field label={tr('Base ref')} value={base} testID="base-ref" />
                </If>
                <View
                  class="flex-row items-center gap-1"
                  style={{ borderBottomWidth: 1, borderColor: token('border') }}
                >
                  <Each of={sources}>
                    {(item) => (
                      <View
                        style={{
                          borderBottomWidth: 1,
                          borderColor:
                            source() === item().mode ? token('foreground') : 'transparent'
                        }}
                      >
                        <Tool
                          name={item().icon}
                          side={30}
                          label={item().title}
                          ink={source() === item().mode ? 'foreground' : 'muted-foreground'}
                          testID={`source-${item().mode}`}
                          onPress={() => {
                            source.set(item().mode)
                            op.error.set('')
                          }}
                        />
                      </View>
                    )}
                  </Each>
                </View>
                <View style={box()}>
                  <Icon name="Search" size={13} />
                  <Input
                    testID="workspace-name"
                    value={name()}
                    autoFocus
                    placeholder={sources.find((item) => item.mode === source())?.placeholder}
                    onChange={(e) => name.set(e.value)}
                    onSubmit={submit}
                    style={{
                      fontFamily: Geist,
                      fontSize: 13,
                      height: 34,
                      flex: 1,
                      color: token('foreground'),
                      placeholderColor: token('muted-foreground')
                    }}
                  />
                  <If
                    when={source() === 'branch'}
                    else={
                      <Tool
                        name="Sparkles"
                        label={tr('Suggest a name')}
                        size={13}
                        side={20}
                        onPress={() => {
                          source.set('name')
                          name.set(randomName())
                        }}
                      />
                    }
                  >
                    <Tool
                      name="ChevronDown"
                      label={tr('Choose branch')}
                      size={14}
                      side={20}
                      onPress={() => app.run(chooseRef(true))}
                    />
                  </If>
                </View>
              </View>
            </If>
            <View style={{ gap: 6 }}>
              <Label ink="muted-foreground" size={12} weight={500}>
                {tr('Agent [Optional]')}
              </Label>
              <View class="flex-row items-center" style={{ gap: 4, flexWrap: 'wrap' }}>
                <Each of={[undefined, ...agents()]}>
                  {(id) => (
                    <Button
                      style={{
                        ...box(),
                        height: 30,
                        gap: 5,
                        paddingHorizontal: 8,
                        backgroundColor: agent() === id() ? token('selected') : token('background'),
                        borderColor: agent() === id() ? token('ring') : token('border')
                      }}
                      onPress={() => agent.set(id())}
                    >
                      <AgentMark agent={id()} size={15} fallback="SquareTerminal" />
                      <Label size={12} weight={500}>
                        {id() ? agentNames[id() ?? 'terminal'] : tr('Terminal')}
                      </Label>
                    </Button>
                  )}
                </Each>
              </View>
            </View>
          </CreateOptions>
        </Frame>
      }
    >
      {(prompt) => <ReviewSetup app={app} prompt={prompt()} />}
    </If>
  )
}
