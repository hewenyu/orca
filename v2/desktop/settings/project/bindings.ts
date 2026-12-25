import { signal, computed, cleanup } from 'nsh'
import { z } from 'zod'
import { mergeSecretDeclarations } from '../../../../src/shared/project/config/project-runtime-secret-env'
import type { ProjectSecretDeclaration } from '../../../../src/shared/project/project-config-types'
import { tr } from '../../i18n/language'
import type { ProjectState } from './state'

const bindings = z.object({
  bindings: z.array(
    z.object({ name: z.string(), kind: z.string(), referenceDisplay: z.string().optional() })
  )
})
const readiness = z.object({
  ready: z.boolean(),
  entries: z.array(z.object({ name: z.string(), status: z.string() })),
  protectionGap: z.string().nullable(),
  vaultAvailable: z.boolean().optional()
})
const files = z.object({
  hooks: z
    .object({
      secrets: z
        .array(
          z.object({
            name: z.string(),
            description: z.string().optional(),
            required: z.boolean().optional(),
            stage: z.enum(['runtime', 'build', 'both']).optional()
          })
        )
        .optional()
    })
    .nullish()
})

export function secrets(s: ProjectState) {
  const yaml = signal<ProjectSecretDeclaration[]>([])
  const list = signal<z.infer<typeof bindings>['bindings']>([])
  const status = signal<z.infer<typeof readiness>>()
  const busy = signal(false)
  const ready = signal(false)
  const failed = signal(false)
  const ctrl = new AbortController()
  cleanup(() => ctrl.abort())
  const saved = () => s.config().secretDeclarations ?? []
  const declarations = computed(() => mergeSecretDeclarations(saved(), yaml()))
  const fromFile = (name: string) => yaml().some((item) => item.name === name)
  const match = (name: string) => list().find((item) => item.name === name)
  const declared = (name: string) => declarations().find((item) => item.name === name)
  const rows = computed(() => [
    ...new Set([...declarations().map((v) => v.name), ...list().map((v) => v.name)])
  ])
  const reserved = (name: string) =>
    !!match(name) || !!declared(name) || saved().some((d) => d.name === name)
  const summary = (name: string) => {
    const binding = match(name)
    const state = status()?.entries.find((d) => d.name === name)
    return [
      fromFile(name) ? 'orca.yaml' : undefined,
      !declared(name) ? tr('Not declared') : undefined,
      binding ? binding.referenceDisplay || tr('Local vault') : tr('Not bound'),
      state ? tr(state.status) : undefined
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const disabled = () => busy() || s.pending() || !ready()
  async function load(fresh = false) {
    busy.set(true)
    failed.set(false)
    try {
      const id = s.id()
      const request = (method: string, params: Record<string, unknown>) =>
        s.client.call(method, params, 30000, ctrl.signal)
      const [current, hooks, report] = await Promise.all([
        request('project.listSecretBindings', id),
        s.repo().kind === 'git' ? request('repo.hooks', s.selector) : { hooks: null },
        request('project.checkSecretsReadiness', {
          ...id,
          declarations: fresh ? declarations() : [],
          fresh
        })
      ])
      if (!ctrl.signal.aborted) {
        list.set(bindings.parse(current).bindings)
        yaml.set(files.parse(hooks).hooks?.secrets ?? [])
        status.set(readiness.parse(report))
        ready.set(true)
      }
    } catch {
      if (!ctrl.signal.aborted) {
        failed.set(true)
        ready.set(false)
      }
    } finally {
      busy.set(false)
    }
  }
  void load()
  async function bind(name: string, binding: Record<string, string>) {
    if (binding.kind === 'host-vault' && !status()?.vaultAvailable) {
      throw new Error(tr('Encrypted storage is unavailable.'))
    }
    try {
      await s.write(() =>
        s.client.call('project.setSecretBinding', { ...s.id(), name, ...binding })
      )
    } catch {
      throw new Error(tr('Could not save the binding. Check the provider and try again.'))
    } finally {
      await load()
    }
  }
  async function change(next: ProjectSecretDeclaration) {
    const declarations = saved()
    const found = declarations.some((d) => d.name === next.name)
    await s.changeConfig({
      secretDeclarations: found
        ? declarations.map((v) => (v.name === next.name ? next : v))
        : [...declarations, next]
    })
    await load()
  }
  function remove(name: string, unbindOnly: boolean) {
    const drop = !unbindOnly && !fromFile(name) && !!declared(name)
    s.confirm(drop ? 'Remove secret?' : 'Remove local binding?', name, 'Remove', async () => {
      if (drop) {
        await s.changeConfig({ secretDeclarations: saved().filter((v) => v.name !== name) })
      }
      try {
        if (match(name)) {
          await s.write(() => s.client.call('project.deleteSecretBinding', { ...s.id(), name }))
        }
      } finally {
        await load()
      }
    })
  }
  return {
    status,
    match,
    declared,
    reserved,
    disabled,
    summary,
    ready,
    failed,
    busy,
    load,
    bind,
    change,
    remove,
    rows,
    fromFile
  }
}
export type SecretState = ReturnType<typeof secrets>
