/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { View, signal, computed, cleanup } from 'nsh'
import { z } from 'zod'
import { getCommitMessageAgentCapability } from '../../../../src/shared/source-control/ai/generation/commit-message-agent-spec'
import { SOURCE_CONTROL_ACTION_VARIABLES } from '../../../../src/shared/source-control/ai/recipes/source-control-ai-action-variables'
import { isSupportedPersonalTuiAgent } from '../../../../src/shared/personal/phase1-surface-policy'
import { tr } from '../../i18n/language'
import type { ShellProps } from '../../shell/desktop'
import { record } from '../../shell/records'
import { agentNames, type Agent } from '../../workspaces/agents'
import type { ProjectState } from '../project/state'
import { operation, projectRecipe, applyOverrides } from '../project/overrides'
import { Action, Label, Tool } from '../../ui/controls'
import { defaultAgent, disabled, localAgents } from '../agents'
import { Group, Line, Pick } from '../controls'
import { EditValue } from '../EditValue'
import {
  recipe,
  recipeTitles,
  settings,
  type RecipePatch,
  type ActionId,
  actionIds,
  save
} from './control'

const models = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    thinkingLevels: z.array(z.object({ id: z.string(), label: z.string() })).optional()
  })
)
type Context = ShellProps & { project?: ProjectState }
type Props = Context & { id: ActionId }
function edit(props: Context, patch: RecipePatch) {
  return props.project ? projectRecipe(props.project, patch) : recipe(props.app, patch)
}
function custom(props: Context, customAgentCommand: string) {
  return props.project
    ? applyOverrides(props.project, { customAgentCommand })
    : save(props.app, { ai: { customAgentCommand } })
}
function selected(props: Props) {
  const id = operation(props.id)
  return id ? props.project?.repo().sourceControlAi?.modelOverridesByOperation?.[id] : undefined
}
function Model(props: Props & { agent: Agent }) {
  const { app, id, agent } = props
  const catalog = getCommitMessageAgentCapability(agent)
  const options = signal<z.infer<typeof models>>(models.parse(catalog?.models ?? []))
  const busy = signal(false)
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  const saved = () =>
    props.project ? selected(props) : settings(app)?.ai.modelOverridesByOperation?.[id]
  const treeForProject = () =>
    props.project
      ? app.catalog.worktrees().find((t) => t.repoId === props.project?.summary.id && !t.isArchived)
      : app.catalog.active()
  const current = () => saved()?.selectedModelByAgent?.[agent] || ''
  const effective = () => current() || catalog?.defaultModelId || ''
  const choices = computed(() => {
    const rows = options().map((m) => ({ value: m.id, label: m.label }))
    if (current() && !rows.some((row) => row.value === current())) {
      rows.push({ value: current(), label: current() })
    }
    return [{ value: '', label: tr('Same as default') }, ...rows]
  })
  const levels = computed(() => options().find((m) => m.id === effective())?.thinkingLevels ?? [])
  const waiting = () =>
    props.project?.pending() || app.settings.saving('desktopSourceControl') || busy()
  async function detect() {
    const tree = treeForProject()
    if (!tree || waiting()) {
      return
    }
    busy.set(true)
    try {
      const result = await app.client.call(
        'git.discoverCommitMessageModels',
        { worktree: `id:${tree.id}`, agentId: agent },
        30000,
        ctrl.signal
      )
      if (ctrl.signal.aborted) {
        return
      }
      if (!record(result) || result.success !== true) {
        throw new Error(
          record(result) && typeof result.error === 'string'
            ? result.error
            : tr('Model discovery failed.')
        )
      }
      const rows = models.parse(result.models)
      if (!rows.length) {
        throw new Error(tr('No models found.'))
      }
      options.set(rows)
    } catch (e) {
      if (!ctrl.signal.aborted) {
        app.fail(e)
      }
    } finally {
      busy.set(false)
    }
  }
  return (
    <View style={{ gap: 11 }}>
      <View class="flex-row items-center" style={{ gap: 6, flexWrap: 'wrap' }}>
        <Label grow>{tr('Model')}</Label>
        <Pick
          id={`git-model-${id}`}
          choices={choices()}
          literal
          value={current()}
          disabled={waiting()}
          change={(model) => app.run(edit(props, { id, choice: { agentId: agent, model } }))}
        />
        <Tool
          name="RefreshCw"
          label={tr('Refresh models')}
          disabled={!treeForProject() || waiting()}
          onPress={() => void detect()}
        />
      </View>
      <If when={levels().length}>
        <View class="flex-row items-center" style={{ gap: 6, flexWrap: 'wrap' }}>
          <Label grow>{tr('Reasoning effort')}</Label>
          <Pick
            id={`git-effort-${id}`}
            choices={[
              { value: '', label: 'Default' },
              ...levels().map((l) => ({ value: l.id, label: l.label }))
            ]}
            value={saved()?.selectedThinkingByModel?.[effective()] ?? ''}
            disabled={waiting()}
            change={(effort) =>
              app.run(edit(props, { id, choice: { agentId: agent, model: effective(), effort } }))
            }
          />
        </View>
      </If>
    </View>
  )
}
function Recipe(props: Props) {
  const { app, id } = props
  const [title, description] = recipeTitles[id]
  const generator = ['commitMessage', 'pullRequest', 'branchName', 'conversationName'].includes(id)
  const options = [
    { value: '', label: 'Default agent' },
    ...localAgents.map((value) => ({
      value,
      label: agentNames[value],
      disabled: disabled(app, value)
    })),
    ...(generator && id !== 'conversationName'
      ? [{ value: 'custom', label: 'Custom command' }]
      : [])
  ]
  const local = () =>
    id !== 'conversationName'
      ? props.project?.repo().sourceControlAi?.actionOverrides?.[id]
      : undefined
  const global = () => settings(app)?.ai.actions?.[id]
  const config = () => ({ ...global(), ...local() })
  const agent = () =>
    (config().agentId === null
      ? undefined
      : (config().agentId ?? (generator ? settings(app)?.ai.agentId : undefined))) ??
    defaultAgent(app) ??
    'claude'
  const waiting = () => props.project?.pending() || app.settings.saving('desktopSourceControl')
  function select(value: string) {
    if (value === '' || value === 'custom' || isSupportedPersonalTuiAgent(value)) {
      app.run(edit(props, { id, agentId: value || null }))
    }
  }
  return (
    <Group>
      <Line first title={title} description={description}>
        <Pick
          id={`git-agent-${id}`}
          value={config()?.agentId || ''}
          choices={options}
          disabled={waiting()}
          change={select}
        />
      </Line>
      <View style={{ gap: 10, paddingTop: 9, paddingBottom: 16 }}>
        <If when={props.project}>
          <View class="flex-row items-center" style={{ gap: 5 }}>
            <Label grow ink="muted-foreground">
              {tr(local() || selected(props) ? 'Project override' : 'Using global settings')}
            </Label>
            <Action
              label={tr('Use global')}
              testID={`reset-${id}`}
              disabled={waiting() || !(local() || selected(props))}
              onPress={() => {
                if (props.project) {
                  app.run(projectRecipe(props.project, { id }, true))
                }
              }}
            />
          </View>
        </If>
        <If when={generator && isSupportedPersonalTuiAgent(agent())}>
          <Each of={localAgents.filter((a) => a === agent())} key={(a) => a}>
            {(a) => <Model app={app} project={props.project} id={id} agent={a()} />}
          </Each>
          <Label weight={500}>{tr('Arguments')}</Label>
          <EditValue
            id={`git-arguments-${id}`}
            value={config()?.agentArgs || ''}
            placeholder="--flag"
            disabled={waiting()}
            save={(agentArgs) => edit(props, { id, agentArgs })}
          />
        </If>
        <Label weight={500}>{tr('Command template')}</Label>
        <EditValue
          id={`git-template-${id}`}
          value={config()?.commandInputTemplate ?? '{basePrompt}'}
          multiline
          disabled={waiting()}
          save={(commandInputTemplate) => edit(props, { id, commandInputTemplate })}
        />
        <Label size={12} ink="muted-foreground" lines={4}>
          {[tr('Variables'), ...SOURCE_CONTROL_ACTION_VARIABLES[id].map((k) => `{${k}}`)].join(
            '   '
          )}
        </Label>
      </View>
    </Group>
  )
}
export function Recipes(props: Context) {
  const { app } = props
  return (
    <View style={{ gap: 15 }}>
      <Label weight={600} size={15}>
        {tr('Action recipes')}
      </Label>
      <Label ink="muted-foreground" lines={3}>
        {tr('Use variables to include context. Default follows your preferred agent.')}
      </Label>
      <Each
        of={props.project ? actionIds.filter((id) => id !== 'conversationName') : actionIds}
        key={(id) => id}
      >
        {(id) => <Recipe app={app} project={props.project} id={id()} />}
      </Each>
      <Group>
        <Line
          first
          stack
          title="Custom command"
          description="For custom commit, pull request and branch naming commands, use {prompt} to pass input as an argument or omit it to use stdin."
        >
          <EditValue
            id="git-custom-command"
            value={
              props.project
                ? (props.project.repo().sourceControlAi?.customAgentCommand ?? '')
                : (settings(app)?.ai.customAgentCommand ?? '')
            }
            placeholder={
              props.project ? settings(app)?.ai.customAgentCommand || tr('Use global') : undefined
            }
            disabled={props.project?.pending() || app.settings.saving('desktopSourceControl')}
            save={(v) => custom(props, v)}
          />
        </Line>
      </Group>
    </View>
  )
}
