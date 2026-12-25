import { cleanup, Scroll, signal, View, windowSize } from 'nsh'
import { z } from 'zod'
import { tr } from '../i18n/language'
import type { Desktop } from '../shell/desktop'
import { Action, Label } from '../ui/controls'
import { Frame } from '../ui/dialog'

const hooks = z.object({
  setupConfig: z
    .object({ source: z.enum(['local', 'yaml', 'both']), command: z.string() })
    .nullish(),
  setupRunPolicy: z.enum(['run-by-default', 'skip-by-default', 'ask']),
  setupTrust: z.object({ contentHash: z.string().min(1), scriptContent: z.string() }).nullish()
})
type Prompt = { command: string; choose: (choice: 'run' | 'skip' | 'cancel') => void }
export function workspaceSetup(app: Desktop) {
  const prompt = signal<Prompt>()
  const ctrl = new AbortController()
  cleanup(() => {
    ctrl.abort()
    prompt()?.choose('cancel')
  })
  async function check(
    repo: string,
    ref: string | undefined,
    branch: boolean,
    override: boolean | undefined
  ) {
    if (override === false) {
      return { setupDecision: 'skip' }
    }
    const createSource = ref && branch ? { kind: 'branch', ref } : { kind: 'base', baseBranch: ref }
    const {
      setupConfig: config,
      setupRunPolicy: policy,
      setupTrust: trust
    } = hooks.parse(await app.client.call('repo.hooks', { repo, createSource }, 15000, ctrl.signal))
    if (ctrl.signal.aborted) {
      throw new Error(tr('Cancelled'))
    }
    if (!config || (!override && policy === 'skip-by-default')) {
      return { setupDecision: 'skip' }
    }
    const shared = config.source !== 'local'
    if (
      shared &&
      (!trust || !trust.scriptContent.trim() || !config.command.startsWith(trust.scriptContent))
    ) {
      throw new Error(tr('Unable to verify setup. Skip setup or check the project scripts.'))
    }
    if (shared || (policy === 'ask' && !override)) {
      const choice = await new Promise<'run' | 'skip' | 'cancel'>((resolve) => {
        prompt.set({ command: config.command, choose: resolve })
      })
      prompt.set(undefined)
      if (choice === 'cancel') {
        throw new Error(tr('Cancelled'))
      }
      if (choice === 'skip') {
        return { setupDecision: 'skip' }
      }
    }
    return { setupDecision: 'run', ...(shared ? { approvedSetupHash: trust?.contentHash } : {}) }
  }
  return { prompt, check }
}
export function ReviewSetup(props: { app: Desktop; prompt: Prompt }) {
  return (
    <Frame app={props.app} title={tr('Run project setup hooks?')}>
      <Label ink="muted-foreground" lines={4}>
        {tr('Review these commands before running them in the new worktree.')}
      </Label>
      <Scroll style={{ height: Math.max(90, Math.min(310, windowSize().height - 290)) }}>
        <Label lines={0}>{props.prompt.command}</Label>
      </Scroll>
      <View class="flex-row items-center" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Action
          variant="ghost"
          label={tr('Cancel')}
          testID="setup-cancel"
          onPress={() => props.prompt.choose('cancel')}
        />
        <View class="flex-1" />
        <Action
          label={tr('Skip setup')}
          testID="setup-skip"
          onPress={() => props.prompt.choose('skip')}
        />
        <Action
          label={tr('Run once')}
          testID="setup-run"
          primary
          onPress={() => props.prompt.choose('run')}
        />
      </View>
    </Frame>
  )
}
