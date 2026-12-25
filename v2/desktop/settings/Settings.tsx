/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { bind } from '../shortcuts/dispatch'
import { computed, Scroll, View, token, windowSize, effect, type InputRef } from 'nsh'
import { Input } from 'nsh/base'
import { tr } from '../i18n/language'
import { AppRail, LeftTitle } from '../shell/Rail'
import type { ShellProps } from '../shell/desktop'
import { Geist, Icon, Label, Row, Tool } from '../ui/controls'
import { groups, matches, pages, type Route } from './routes'
import { projectPages, pages as projectLabels } from './project/pages'
import { Content } from './Content'
import { uiScale } from './device'

function NavHeading(props: { label: string }) {
  return (
    <View style={{ marginTop: 20, paddingLeft: 12, marginBottom: 4 }}>
      <Label ink="muted-foreground" weight={500} size={12}>
        {tr(props.label)}
      </Label>
    </View>
  )
}

function Navigation(props: ShellProps) {
  const { app } = props
  const { current, search, go, project } = app.route
  let input: InputRef | undefined
  effect(() =>
    bind(app, {
      'settings.search': () => {
        input?.focus()
        input?.setSelection(0, search().length)
      }
    })
  )
  const needle = computed(() => search().trim().toLowerCase())
  const items = computed(() =>
    groups
      .map((group) => ({ ...group, pages: group.pages.filter((page) => matches(page, needle())) }))
      .filter((group) => group.pages.length)
  )
  const projects = computed(() =>
    app.catalog
      .settingsProjects()
      .filter(
        (p) =>
          p.displayName.toLowerCase().includes(needle()) ||
          projectPages.some((row) =>
            `${tr(row.title)} ${tr(row.description)}`.toLowerCase().includes(needle())
          )
      )
  )
  const selected = (id: string) => {
    const route = current()
    return route.page === 'project' && route.id === id
  }
  function openFirst() {
    const page = items()[0]?.pages[0]
    if (page) {
      go(page)
    } else if (projects()[0]) {
      project(projects()[0].id)
    }
  }
  return (
    <View class="flex-1 min-w-0" style={{ paddingHorizontal: 12 }}>
      <Row
        label={tr('Back to app')}
        icon="ArrowLeft"
        testID="settings-back"
        onPress={() => app.show('workspaces')}
        wrap
        style={{ minHeight: 46, paddingHorizontal: 12 }}
      />
      <View
        class="flex-row items-center"
        style={{
          height: 33,
          marginTop: 5,
          marginBottom: 14,
          borderWidth: 1,
          borderColor: token('seam'),
          paddingLeft: 11,
          gap: 7,
          borderRadius: 8,
          backgroundColor: token('panel')
        }}
      >
        <Icon name="Search" size={15} />
        <Input
          testID="settings-search"
          ref={(node) => {
            input = node
          }}
          value={search()}
          placeholder={tr('Search settings')}
          onChange={(e) => search.set(e.value)}
          onSubmit={openFirst}
          style={{
            flex: 1,
            minWidth: 0,
            height: 30,
            borderWidth: 0,
            paddingHorizontal: 3,
            fontFamily: Geist,
            fontSize: 13,
            color: token('foreground'),
            backgroundColor: 'transparent',
            placeholderColor: token('muted-foreground')
          }}
        />
        <If when={search()}>
          <Tool name="X" side={22} label={tr('Clear')} onPress={() => search.set('')} />
        </If>
      </View>
      <Scroll class="flex-1" testID="settings-navigation">
        <View style={{ paddingTop: 9, gap: 2, paddingBottom: 8 }}>
          <Each of={items()} key={(item) => item.label}>
            {(section) => (
              <View style={{ gap: 2 }}>
                <If when={section().label}>
                  <NavHeading label={section().label} />
                </If>
                <Each of={section().pages} key={(id) => id}>
                  {(page) => (
                    <Row
                      testID={`settings-page-${page()}`}
                      label={tr(pages[page()].label)}
                      icon={pages[page()].icon}
                      wrap
                      style={{ paddingHorizontal: 12 }}
                      active={current().page === page()}
                      onPress={() => go(page())}
                    />
                  )}
                </Each>
              </View>
            )}
          </Each>
          <If when={projects().length}>
            <NavHeading label="Projects" />
            <Each of={projects()} key={(p) => p.id}>
              {(p) => (
                <Row
                  label={p().displayName}
                  testID={`settings-project-${p().displayName}`}
                  shortcut={p().hiddenAt ? tr('Hidden') : undefined}
                  icon={p().kind === 'git' ? 'FolderGit2' : 'Folder'}
                  style={{ height: 32, paddingHorizontal: 12 }}
                  active={selected(p().id)}
                  onPress={() => project(p().id)}
                />
              )}
            </Each>
          </If>
          <If when={!items().length && !projects().length}>
            <View style={{ padding: 12 }}>
              <Label ink="muted-foreground" lines={3}>
                {tr('No results found')}
              </Label>
            </View>
          </If>
        </View>
      </Scroll>
      <View
        style={{ borderTopWidth: 1, borderColor: token('border'), paddingBottom: 7, paddingTop: 7 }}
      >
        <Row
          icon="FolderCog"
          label={tr('Project Settings')}
          shortcut={String(app.catalog.settingsProjects().length)}
          onPress={() => project('')}
          testID="settings-project"
          wrap
          style={{ minHeight: 33, paddingHorizontal: 12 }}
          disabled={!app.catalog.settingsProjects().length}
        />
        <Row
          icon="CircleDashed"
          label={tr('Onboarding checklist')}
          wrap
          style={{ minHeight: 33, paddingHorizontal: 12 }}
          onPress={() => app.open({ kind: 'onboarding' })}
        />
      </View>
    </View>
  )
}

function routeKey(target: Route) {
  return target.page === 'project' ? `project-${target.id}-${target.detail ?? 'home'}` : target.page
}
export function Settings(props: ShellProps) {
  const { app } = props
  const current = app.route.current
  const target = computed(() => {
    const route = current()
    return route.page === 'project'
      ? app.catalog.settingsProjects().find((p) => p.id === route.id)
      : undefined
  })
  const title = computed(() => {
    const route = current()
    return route.page === 'project'
      ? (target()?.displayName ?? tr('Projects'))
      : tr(pages[route.page].label)
  })
  const detail = () => {
    const route = current()
    return route.page === 'project' && route.detail ? tr(projectLabels[route.detail].title) : ''
  }
  const navigationWidth = () => {
    const width = windowSize().width
    const base = width >= 1060 ? 296 : 248
    return Math.min(Math.floor(width * 0.34), base + Math.max(0, Math.round((uiScale() - 1) * 168)))
  }
  const back = () => app.show('workspaces')
  return (
    <View testID="settings-contents" class="flex-row flex-1 bg-chrome">
      <View style={{ width: navigationWidth() }}>
        <LeftTitle app={app} minimal />
        <View class="flex-row flex-1">
          <If when={app.prefs.rail()}>
            <AppRail app={app} />
          </If>
          <Navigation app={app} />
        </View>
      </View>
      <View
        class="flex-1 min-w-0"
        style={{
          marginTop: 36,
          marginRight: 7,
          borderWidth: 1,
          borderColor: token('border'),
          borderRadius: 8,
          backgroundColor: token('background'),
          overflow: 'hidden'
        }}
      >
        <View
          class="flex-row items-center"
          style={{ paddingLeft: 16, paddingRight: 16, height: 48, gap: 9 }}
        >
          <Label ink="muted-foreground" size={13}>
            {current().page === 'project' ? tr('Project Settings') : tr('Settings')}
          </Label>
          <Icon name="ChevronRight" size={13} />
          <Label grow={!detail()} size={13} weight={600}>
            {title()}
          </Label>
          <If when={detail()}>
            <Icon name="ChevronRight" size={13} />
            <Label grow size={13} weight={600}>
              {detail()}
            </Label>
          </If>
          <Tool
            label={tr('Close settings')}
            name="X"
            size={16}
            testID="settings-close"
            onPress={back}
          />
        </View>
        <Each of={[current()]} key={routeKey}>
          {(route) => (
            <Scroll class="flex-1" testID={`settings-content-${route().page}`}>
              <View
                style={{
                  paddingHorizontal: windowSize().width < 1100 ? 18 : 32,
                  alignItems: 'center',
                  paddingTop: 21,
                  paddingBottom: 68
                }}
              >
                <View style={{ width: '100%', maxWidth: 720, gap: 36, minWidth: 0 }}>
                  <Content app={app} route={route()} project={target()} />
                </View>
              </View>
            </Scroll>
          )}
        </Each>
      </View>
    </View>
  )
}
