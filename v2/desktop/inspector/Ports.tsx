/* oxlint-disable react/jsx-no-undef -- NSH supplies If and Each. */
import { tr } from '../i18n/language'
import { View, Scroll, token, Clipboard, signal, computed, cleanup, windowSize } from 'nsh'
import { Button } from 'nsh/base'
import { Label, Tool, Icon } from '../ui/controls'
import { record } from '../shell/catalog'
import type { ShellProps } from '../shell/desktop'
import { switchPanel } from '../shell/menus'
import { openPage, webAddress } from './external'
import { portUrl, type Port } from './listeners'

function Listener(props: ShellProps & { port: Port; index: number; group: string }) {
  const { app } = props
  const url = computed(() => portUrl(props.port))
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const page = signal('')
  const probing = signal(false)
  const id = () => `${props.group}-${props.index}`
  async function inspect() {
    const { port, connectHost, protocol } = props.port
    probing.set(true)
    try {
      const result = await app.client.call(
        'workspacePorts.probePage',
        {
          host: connectHost,
          port,
          protocol: protocol === 'https' ? 'https' : 'http'
        },
        10000,
        controller.signal
      )
      if (!controller.signal.aborted) {
        page.set(
          record(result) && result.kind === 'page'
            ? String(result.title || tr('Web page'))
            : tr('No web page detected')
        )
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        throw reason
      }
    } finally {
      if (!controller.signal.aborted) {
        probing.set(false)
      }
    }
  }
  function stop() {
    const port = props.port
    if (port.kind === 'workspace') {
      app.open({
        kind: 'confirm',
        title: tr('Stop this process?'),
        description: tr(
          '{{name}} (PID {{pid}}) in {{workspace}} is listening on {{host}}:{{port}}. Stopping it also closes its other connections.',
          {
            name: port.processName || tr('Process'),
            pid: port.pid ?? '—',
            workspace: port.owner.displayName,
            host: port.connectHost,
            port: port.port
          }
        ),
        action: tr('Stop process'),
        run: () => app.ports.stop(port)
      })
    }
  }
  return (
    <View style={{ paddingVertical: 5, paddingHorizontal: 10 }} testID={`listener-${id()}`}>
      <View class="flex-row items-center" style={{ gap: 4 }}>
        <View class="flex-1 min-w-0">
          <Label size={13} weight={500}>
            {url().replace(/^https?:\/\//, '')}
          </Label>
          <Label size={11} ink="muted-foreground">
            {[props.port.processName, props.port.pid ? `PID ${props.port.pid}` : '']
              .filter(Boolean)
              .join(' · ') || props.port.bindHost}
          </Label>
        </View>
        <If when={props.port.kind === 'workspace'}>
          <Tool
            name="Info"
            label={tr('Check web page')}
            side={23}
            size={13}
            disabled={probing()}
            testID={`inspect-port-${id()}`}
            onPress={() => app.run(inspect())}
          />
        </If>
        <Tool
          name="Copy"
          label={tr('Copy URL')}
          side={23}
          size={13}
          testID={`copy-port-${id()}`}
          onPress={() =>
            app.run(Clipboard.writeText(url()).then(() => app.toast(tr('Copied URL'))))
          }
        />
        <Tool
          name="Globe"
          label={tr('Open in browser')}
          side={23}
          size={13}
          testID={`open-port-${id()}`}
          disabled={!webAddress(url())}
          onPress={() => app.run(openPage(url()))}
        />
        <If
          when={
            props.port.kind === 'workspace' &&
            props.port.pid &&
            props.port.pid !== app.pid &&
            props.port.processName !== 'Electron'
          }
        >
          <Tool
            name="Power"
            label={tr('Stop process…')}
            side={23}
            size={13}
            testID={`stop-port-${id()}`}
            onPress={stop}
          />
        </If>
      </View>
      <If when={page() || probing()}>
        <Label size={11} lines={2} ink="muted-foreground">
          {probing() ? tr('Checking…') : page()}
        </Label>
      </If>
    </View>
  )
}
export function Ports(props: ShellProps & { popup?: boolean }) {
  const { app } = props
  const { ports } = app
  const expanded = signal(false)
  const refresh = () => app.run(ports.refresh())
  refresh()
  function choose(id: string) {
    app.select(id)
    if (props.popup) {
      app.surface.set(null)
    }
  }
  function pin() {
    app.surface.set(null)
    switchPanel(app, 'ports')
  }
  return (
    <View class={props.popup ? 'bg-popover' : 'flex-1 min-h-0 bg-panel'} testID="ports-view">
      <View
        class="flex-row items-center"
        style={{
          gap: 6,
          height: 34,
          paddingHorizontal: 11,
          borderBottomWidth: 1,
          borderColor: token('border')
        }}
      >
        <Icon name="Plug" size={12} />
        <Label size={12} weight={600} grow>
          {tr('Ports')}
        </Label>
        <Label size={11} ink="muted-foreground">
          {tr('{{count}} workspace · {{external}} external', {
            count: ports.owned().length,
            external: ports.others().length
          })}
        </Label>
        <Tool
          name="RefreshCw"
          side={22}
          size={12}
          label={tr('Refresh ports')}
          testID="refresh-ports"
          onPress={refresh}
          disabled={ports.loading()}
        />
        <If when={props.popup}>
          <Tool
            name="PanelRight"
            side={22}
            size={12}
            label={tr('Show Ports in sidebar')}
            testID="ports-sidebar"
            onPress={pin}
          />
        </If>
      </View>
      <Scroll
        class={props.popup ? '' : 'flex-1'}
        style={{ maxHeight: props.popup ? Math.min(440, windowSize().height - 110) : undefined }}
      >
        <If when={ports.error() || !ports.owned().length}>
          <View class="items-center justify-center" style={{ minHeight: 48, padding: 10 }}>
            <Label size={12} lines={3} ink={ports.error() ? 'destructive' : 'muted-foreground'}>
              {ports.error() ||
                tr(ports.loading() ? 'Checking ports…' : 'No workspace ports detected')}
            </Label>
          </View>
        </If>
        <Each of={ports.groups()} key={(group) => group.id}>
          {(group, index) => (
            <View>
              <Button
                class="flex-row items-center"
                style={{ height: 29, paddingHorizontal: 12, gap: 6 }}
                hoverStyle={{ backgroundColor: token('hover') }}
                testID={`port-owner-${index()}`}
                onPress={() => choose(group().id)}
              >
                <Icon
                  name={group().id === app.catalog.activeId() ? 'Crosshair' : 'FolderGit2'}
                  size={12}
                />
                <Label size={12} weight={600} grow>
                  {group().name}
                </Label>
                <Label size={11} ink="muted-foreground">
                  {group().ports.length}
                </Label>
              </Button>
              <Each of={group().ports} key={(r) => r.id}>
                {(port, i) => (
                  <Listener app={app} group={String(index())} port={port()} index={i()} />
                )}
              </Each>
            </View>
          )}
        </Each>
        <If when={ports.others().length}>
          <Button
            class="flex-row items-center"
            style={{
              height: 34,
              paddingHorizontal: 12,
              gap: 6,
              borderTopWidth: 1,
              borderColor: token('border')
            }}
            testID="show-external"
            onPress={() => expanded.update((v) => !v)}
          >
            <Label size={11} weight={600} ink="muted-foreground" grow>
              {tr('EXTERNAL PORTS')}
            </Label>
            <Label size={11} ink="muted-foreground">
              {ports.others().length}
            </Label>
            <Icon name={expanded() ? 'ChevronDown' : 'ChevronRight'} size={12} />
          </Button>
          <If when={expanded()}>
            <Each of={ports.others()} key={(r) => r.id}>
              {(port, i) => <Listener app={app} group="external" port={port()} index={i()} />}
            </Each>
          </If>
        </If>
      </Scroll>
    </View>
  )
}

export function PortsPopover(props: ShellProps) {
  return (
    <View
      style={{
        position: 'absolute',
        bottom: 32,
        right: 14,
        width: Math.min(384, windowSize().width - 28),
        overflow: 'hidden',
        borderWidth: 1,
        borderRadius: 8,
        borderColor: token('border'),
        boxShadow: '0 9px 32px #0000002b'
      }}
    >
      <Ports app={props.app} popup />
    </View>
  )
}
