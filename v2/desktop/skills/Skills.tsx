/* oxlint-disable react/jsx-no-undef -- NSH compiles If and Each. */
import { Scroll, View, signal, effect, computed, token } from 'nsh'
import { Button } from 'nsh/base'
import { Menu } from 'nsh/desktop'
import { age, tr } from '../i18n/language'
import type { ShellProps } from '../shell/desktop'
import { errorText } from '../shell/catalog'
import { Action, Badge, Icon, Label, Tool } from '../ui/controls'
import { Filters, sourceName } from './Filters'
import { Bundled, agentLabel, bundleState } from './Bundled'
import { canDelete, fileActions } from './Details'
import { inventory, names, type Skill } from './operations'

export function Skills(props: ShellProps) {
  const { app } = props
  const skills = signal<Skill[]>([])
  const revision = signal(0)
  const loading = signal(true)
  const issue = signal('')
  const partial = signal<string[]>([])
  const roots = signal<string[]>([])
  const root = signal('')
  const manage = signal(false)
  const query = signal('')
  const source = signal('')
  const provider = signal('')
  const limit = signal(60)
  const refresh = () => revision.update((n) => n + 1)
  const target = computed(() => {
    const tree = app.catalog.active()
    return tree ? { cwd: tree.path, worktreeId: tree.id } : {}
  })
  effect(() => {
    const current = target()
    const attempt = revision()
    const ctrl = new AbortController()
    issue.set('')
    skills.set([])
    partial.set([])
    roots.set([])
    loading.set(true)
    void app.client
      .call(
        'skills.discover',
        attempt ? { ...current, refresh: true } : current,
        30000,
        ctrl.signal
      )
      .then((raw) => {
        if (ctrl.signal.aborted) {
          return
        }
        const scan = inventory.parse(raw)
        partial.set(
          scan.sources.filter((s) => s.skippedReason === 'unavailable').map((s) => s.path)
        )
        const paths = [
          ...new Set(scan.sources.filter((s) => s.exists && !s.skippedReason).map((s) => s.path))
        ]
        roots.set(paths)
        root.update((path) => (paths.includes(path) ? path : ''))
        skills.set(scan.skills)
      })
      .catch((cause) => {
        if (!ctrl.signal.aborted) {
          issue.set(errorText(cause))
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) {
          loading.set(false)
        }
      })
    return () => ctrl.abort()
  })
  function selectFolder() {
    void Menu.popup(
      ['', ...roots()].map((value) => ({
        label: value || tr('All sources'),
        checked: value === root(),
        onSelect: () => root.set(value)
      }))
    )
  }
  const found = computed(() => {
    const words = query().trim().toLowerCase().split(/\s+/)
    return skills().filter(
      (s) =>
        (!root() || s.rootPath === root() || s.rootPaths?.includes(root())) &&
        (!source() || s.sourceKind === source()) &&
        (!provider() || s.providers.includes(provider())) &&
        words.every((w) =>
          [
            s.name,
            s.description,
            s.sourceLabel,
            s.skillFilePath,
            s.pluginName,
            ...s.providers
          ].some((v) => v?.toLowerCase().includes(w))
        )
    )
  })
  const allBundles = names.map((name) => bundleState(app, name, revision))
  const bundles = computed(() => {
    if (root() || (source() && source() !== 'bundled')) {
      return []
    }
    const words = query().trim().toLowerCase().split(/\s+/)
    return allBundles.filter(({ name, plan }) => {
      const agents = plan()?.agents
      if (provider() && agents && !agents.includes(provider())) {
        return false
      }
      const text = [name, ...(agents ?? []).map(agentLabel)].join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    })
  })
  function openDetails(skill: Skill, deleting = false) {
    app.open({ kind: 'skill', skill, target: target(), refresh, deleting })
  }
  function actions(skill: Skill) {
    const { copy, reveal } = fileActions(app, skill)
    app.run(
      Menu.popup([
        { label: tr('View details'), onSelect: () => openDetails(skill) },
        { label: tr('Reveal file'), onSelect: reveal },
        { label: tr('Copy path'), onSelect: copy },
        { type: 'separator' },
        {
          label: tr('Delete…'),
          disabled: !canDelete(skill),
          onSelect: () => openDetails(skill, true)
        }
      ])
    )
  }
  const filtered = () => !!(root() || source() || provider() || query().trim())
  function clear() {
    root.set('')
    source.set('')
    provider.set('')
    query.set('')
    limit.set(60)
  }
  return (
    <View
      class="flex-1 min-w-0 bg-background"
      style={{
        marginTop: 36,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: token('border'),
        overflow: 'hidden'
      }}
      testID="skills"
    >
      <View
        class="flex-row items-center"
        style={{
          paddingHorizontal: 22,
          minHeight: 52,
          gap: 8,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Label size={15} weight={600}>
          {tr('Skills')}
        </Label>
        <View
          class="bg-muted"
          style={{ borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 }}
        >
          <Label size={11} ink="muted-foreground">
            {String(skills().length + names.length)}
          </Label>
        </View>
        <Button
          testID="skills-source"
          onPress={selectFolder}
          class="flex-row items-center"
          style={{ paddingHorizontal: 9, minHeight: 28, maxWidth: '38%', gap: 6, borderRadius: 6 }}
          hoverStyle={{ backgroundColor: token('hover') }}
        >
          <Label size={12} ink={root() ? 'foreground' : 'muted-foreground'}>
            {root() || tr('{{count}} sources', { count: roots().length })}
          </Label>
          <Icon name="ChevronDown" size={12} />
        </Button>
        <View class="flex-1" />
        <Tool
          name="Sun"
          testID="skills-manage"
          label={tr('Sunshine skills')}
          active={manage()}
          onPress={() => manage.update((v) => !v)}
        />
        <Tool
          name="RefreshCw"
          label={tr('Refresh')}
          testID="skills-refresh"
          disabled={loading()}
          onPress={refresh}
        />
        <Tool
          name="X"
          label={tr('Close skills')}
          testID="skills-close"
          onPress={() => app.show('workspaces')}
        />
      </View>
      <If
        when={!manage()}
        else={
          <Scroll class="flex-1">
            <View style={{ padding: 22 }}>
              <Bundled app={app} refresh={refresh} entries={allBundles} />
              <Action label={tr('Back to skills')} onPress={() => manage.set(false)} />
            </View>
          </Scroll>
        }
      >
        <Filters
          app={app}
          rows={skills()}
          providers={allBundles.flatMap((item) => item.plan()?.agents ?? [])}
          source={source()}
          selectSource={source.set}
          provider={provider()}
          selectProvider={provider.set}
          query={query()}
          search={query.set}
          filtered={filtered()}
          clear={clear}
        />
        <Scroll class="flex-1" testID="skills-list">
          <View style={{ paddingTop: 6, paddingHorizontal: 12, paddingBottom: 20 }}>
            <If when={partial().length}>
              <Label ink="destructive" lines={40}>
                {[tr('Could not scan skills'), ...partial()].join('\n')}
              </Label>
            </If>
            <If when={!found().length && (!bundles().length || loading() || issue())}>
              <View class="items-center" style={{ paddingVertical: 46, gap: 12 }}>
                <Icon name="BookOpen" size={28} />
                <Label weight={600} lines={2}>
                  {tr(
                    loading()
                      ? 'Scanning skills'
                      : issue()
                        ? 'Could not scan skills'
                        : filtered()
                          ? 'No matches'
                          : 'No skills found'
                  )}
                </Label>
                <If when={issue()}>
                  <Label ink="destructive" lines={10}>
                    {issue()}
                  </Label>
                  <Action label={tr('Retry')} onPress={refresh} />
                </If>
                <If when={!loading() && !issue() && filtered()}>
                  <Action label={tr('Clear filters')} onPress={clear} />
                </If>
              </View>
            </If>
            <If when={found().length}>
              <View>
                <Each of={found().slice(0, limit())} key={(s) => s.id}>
                  {(row) => (
                    <View
                      class="flex-row items-center"
                      style={{
                        borderBottomWidth: 1,
                        borderColor: token('border'),
                        gap: 6,
                        paddingRight: 8
                      }}
                      onContextMenu={() => actions(row())}
                    >
                      <Button
                        class="flex-row items-center"
                        style={{
                          paddingVertical: 12,
                          paddingHorizontal: 11,
                          gap: 14,
                          borderRadius: 6,
                          flex: 1,
                          minWidth: 0
                        }}
                        hoverStyle={{ backgroundColor: token('hover') }}
                        testID={`skill-${row().name}`}
                        onPress={() => openDetails(row())}
                      >
                        <View class="flex-1 min-w-0" style={{ gap: 2 }}>
                          <View class="flex-row items-center" style={{ gap: 8, flexWrap: 'wrap' }}>
                            <Label weight={600} size={14}>
                              {row().name}
                            </Label>
                            <Badge filled label={tr(row().installed ? 'Installed' : 'Available')} />
                            <Badge muted label={sourceName(row().sourceKind)} />
                          </View>
                          <Label size={12} ink="muted-foreground">
                            {row().description || tr('No description found.')}
                          </Label>
                        </View>
                        <View style={{ alignSelf: 'flex-start', maxWidth: '38%' }}>
                          <Label size={11.5} ink="muted-foreground" lines={2}>
                            {[
                              row().providers.map(agentLabel).join(', '),
                              row().updatedAt ? age(row().updatedAt ?? 0, app.clock()) : ''
                            ]
                              .filter(Boolean)
                              .join('  ·  ')}
                          </Label>
                        </View>
                      </Button>
                      <Tool
                        name="Ellipsis"
                        testID={`skill-menu-${row().name}`}
                        label={tr('More actions')}
                        onPress={() => actions(row())}
                      />
                    </View>
                  )}
                </Each>
                <If when={found().length > limit()}>
                  <Action label={tr('Load more')} onPress={() => limit.update((n) => n + 60)} />
                </If>
              </View>
            </If>
            <If when={bundles().length}>
              <View style={{ paddingHorizontal: 10, marginTop: 18 }}>
                <Bundled app={app} refresh={refresh} entries={bundles()} />
              </View>
            </If>
          </View>
        </Scroll>
      </If>
    </View>
  )
}
