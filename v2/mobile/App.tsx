/* oxlint-disable react/jsx-no-undef -- NSH supplies If. */
import { cleanup, effect, host, mount, signal, untracked, UrlScheme, View } from 'nsh'
import { createNavStack, NavStack } from 'nsh/base'
import { navigation, type Phone, type Route } from './navigation'
import { preferences } from './preferences'
import { createRegistry } from './transport/registry'
import { invitation } from './transport/pairing'
import { colors } from './ui/controls'
import { Workspace } from './workspace/Workspace'
import { Computer, Home } from './ui/Home'
import { Pair } from './ui/Pair'
import { Lock, Unavailable } from './ui/Lock'
import { Diagnostics, Languages } from './ui/Settings'

function screen(phone: Phone, route: Route) {
  switch (route.name) {
    case 'home':
      return <Home phone={phone} />
    case 'language':
      return <Languages phone={phone} />
    case 'pair':
      return <Pair phone={phone} route={route} />
    case 'computer':
      return <Computer phone={phone} session={route.session} />
    case 'diagnostics':
      return <Diagnostics phone={phone} session={route.session} />
    case 'save':
      return <Lock phone={phone} save />
    case 'chats':
    case 'chat':
    case 'terminals':
    case 'terminal':
    case 'workspace':
    case 'directory':
    case 'preview':
    case 'changes':
    case 'diff':
      return <Workspace phone={phone} route={route} />
  }
}
function App() {
  const navigationState = navigation()
  const registry = createRegistry(navigationState.root)
  const prefs = preferences()
  const phone: Phone = { ...navigationState, registry, prefs }
  const gate = createNavStack(['lock'])
  const ready = () => prefs.ready() && ['temporary', 'remembered'].includes(registry.mode())
  const pending = signal<Extract<Route, { name: 'pair' }>>()
  function incoming(url: unknown) {
    if (typeof url !== 'string' || !/^orca:\/\/pair[/?#]/.test(url)) {
      return
    }
    try {
      pending.set({ name: 'pair', peer: invitation(url) })
    } catch {
      pending.set({ name: 'pair', problem: 'Use a mobile pairing code from Settings → Mobile.' })
    }
  }
  cleanup(UrlScheme.on('open', ({ url }) => incoming(url)))
  if (host.available()) {
    cleanup(host.on('pairingLink', incoming))
  }
  effect(() => {
    const link = pending()
    if (link && ready() && !registry.busy()) {
      untracked(() => {
        pending.set(undefined)
        if (phone.stack.routes().at(-1)?.name === 'pair') {
          phone.stack.replace(link)
        } else {
          phone.push(link)
        }
      })
    }
  })
  return (
    <View style={{ flex: 1, backgroundColor: colors().base }}>
      <If
        when={ready()}
        else={
          <NavStack state={gate} style={{ flex: 1 }}>
            {() => (
              <If
                when={registry.mode() === 'locked'}
                else={
                  <If when={registry.mode() === 'unavailable'}>
                    <Unavailable phone={phone} />
                  </If>
                }
              >
                <Lock phone={phone} />
              </If>
            )}
          </NavStack>
        }
      >
        <NavStack state={phone.stack} style={{ flex: 1 }}>
          {(route) => screen(phone, route)}
        </NavStack>
      </If>
    </View>
  )
}
mount(App)
