/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, signal, computed, effect, keymap, cleanup, token } from 'nsh'
import { Button, Input, Switch } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { Geist, Icon, Label, Row, Tool } from '../ui/controls'
import { Field, Frame, operation } from '../ui/dialog'
import { record, type Project } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { Badge } from './Sidebar'
import { installedAgents, agentNames, type Agent } from './agents'
import { randomName, sources, createArgs, shortRef, references, type Source } from './create-source'

const selection = {
  height: 36,
  flexDirection: 'row',
  alignItems: 'center',
  borderRadius: 8,
  borderWidth: 1,
  paddingHorizontal: 10,
  gap: 8
} as const
export function CreateWorkspace(props: ShellProps & { project: Project }) {
  const { app } = props
  const project = signal(props.project)
  const git = computed(() => project().kind === 'git')
  const op = operation(app)
  const name = signal('')
  const base = signal('')
  const defaultRef = signal('')
  const advanced = signal(false)
  const hooks = signal(false)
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
    defaultRef.set('')
    manual.set(false)
    app.run(
      installedAgents(app, id).then((list) => {
        if (!controller.signal.aborted) {
          agents.set(list)
        }
      })
    )
    if (git()) {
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
      const request = {
        repo: `id:${chosen.id}`,
        ...(chosen.kind === 'git'
          ? createArgs(mode, text, base(), bases, candidate)
          : { name: text, displayName: text }),
        runHooks: hooks(),
        comment: comment().trim() || undefined,
        startupAgent: agent(),
        createdWithAgent: agent()
      }
      const signature = JSON.stringify(request)
      if (previous !== signature) {
        previous = signature
        mutationId = crypto.randomUUID()
      }
      const result = await app.client.call(
        'worktree.create',
        { ...request, clientMutationId: mutationId },
        180000
      )
      if (!record(result) || !record(result.worktree) || typeof result.worktree.id !== 'string') {
        throw new Error('Workspace creation was not confirmed.')
      }
      const id = result.worktree.id
      app.prefs.collapsed.update((ids) => ids.filter((key) => key !== chosen.id))
      await app.catalog.refresh((w) => w.id === id)
      app.floating.set(false)
      app.show('workspaces')
      if (more()) {
        app.open({ kind: 'tree', project: chosen })
      }
      if (Array.isArray(result.warnings)) {
        for (const warning of result.warnings) {
          if (typeof warning === 'string') {
            app.toast(warning)
          } else if (record(warning) && typeof warning.message === 'string') {
            app.toast(warning.message)
          }
        }
      }
    })
  }
  cleanup(keymap.bind('mod+enter', submit, { when: 'always' }))
  function chooseProject() {
    app.run(
      Menu.popup(
        app.catalog.projects().map((p) => ({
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
      app.toast('No matching branches.')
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
            { label: 'Enter a ref…', onSelect: () => manual.set(true) },
            {
              label: 'Use default',
              onSelect: () => {
                base.set('')
                manual.set(false)
              }
            }
          ])
    ])
  }
  function chooseAgent() {
    app.run(
      Menu.popup([
        { label: 'Terminal', checked: !agent(), onSelect: () => agent.set(undefined) },
        ...agents().map((id) => ({
          label: agentNames[id],
          checked: id === agent(),
          onSelect: () => agent.set(id)
        }))
      ])
    )
  }
  const box = () => ({
    ...selection,
    borderColor: token('border'),
    backgroundColor: token('background')
  })
  return (
    <Frame app={app} title={git() ? 'Create worktree' : 'Create workspace'} error={op.error()}>
      <View style={{ gap: 4, marginTop: 5 }}>
        <View class="flex-row items-center">
          <Label grow ink="muted-foreground" size={12} weight={500}>
            Project
          </Label>
          <Tool
            name="FolderPlus"
            size={12}
            side={20}
            label="Add project"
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
            label="Workspace name"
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
              Create From [Optional]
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
            <Field label="Base ref" value={base} testID="base-ref" />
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
                    borderColor: source() === item().mode ? token('foreground') : 'transparent'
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
                  label="Suggest a name"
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
                label="Choose branch"
                size={14}
                side={20}
                onPress={() => app.run(chooseRef(true))}
              />
            </If>
          </View>
        </View>
      </If>
      <View style={{ gap: 4 }}>
        <View class="flex-row items-center">
          <Label grow ink="muted-foreground" size={12} weight={500}>
            Agent [Optional]
          </Label>
          <Tool label="Choose agent" name="Settings2" size={12} side={20} onPress={chooseAgent} />
        </View>
        <Button style={box()} onPress={chooseAgent}>
          <Icon name={agent() ? 'Sparkles' : 'SquareTerminal'} />
          <Label grow weight={500}>
            {agentNames[agent() ?? 'terminal']}
          </Label>
          <Icon name="ChevronDown" />
        </Button>
      </View>
      <Button
        class="flex-row items-center gap-2"
        style={{ height: 28 }}
        onPress={() => advanced.update((v) => !v)}
      >
        <Label weight={500} size={12}>
          Advanced
        </Label>
        <Icon name={advanced() ? 'ChevronUp' : 'ChevronDown'} size={13} />
      </Button>
      <If when={advanced()}>
        <Field label="Comment" value={comment} testID="comment" />
        <Row
          label="Run project setup hooks"
          icon={hooks() ? 'SquareCheck' : 'Square'}
          onPress={() => hooks.update((v) => !v)}
        />
      </If>
      <View class="flex-row items-center" style={{ marginTop: 10 }}>
        <Switch
          checked={more()}
          onChange={(event) => more.set(event.checked)}
          accessibilityLabel="Create more"
          class="flex-row items-center gap-2"
          trackClass="w-9 h-5 p-0.5 rounded-full bg-border checked:bg-primary"
          thumbClass="w-4 h-4 rounded-full bg-background checked:translate-x-4"
        >
          <Label size={12} ink="muted-foreground">
            Create more
          </Label>
        </Switch>
        <View class="flex-1" />
        <Button
          testID="confirm"
          disabled={app.busy() || invalid()}
          onPress={submit}
          class="flex-row items-center gap-3 bg-primary rounded-lg"
          style={{ height: 33, paddingHorizontal: 12, opacity: app.busy() || invalid() ? 0.6 : 1 }}
        >
          <Label weight={500} ink="primary-foreground" size={12}>
            {app.busy() ? 'Creating…' : 'Create'}
          </Label>
          <View
            style={{
              borderColor: token('subtle'),
              borderWidth: 1,
              borderRadius: 4,
              paddingHorizontal: 4
            }}
          >
            <Label size={10} ink="primary-foreground">
              Ctrl ↵
            </Label>
          </View>
        </Button>
      </View>
    </Frame>
  )
}
