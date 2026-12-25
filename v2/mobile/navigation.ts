import type { Conversation } from './chat/session'
import type { preferences } from './preferences'
import { createNavStack } from 'nsh/base'
import { Keyboard, signal } from 'nsh'
import type { Session, Place } from './transport/session'
import type { Registry } from './transport/registry'
import type { Peer } from './transport/handshake'
export type Scope = { session: Session; place: Place }
export type Route =
  | { name: 'home' | 'language' | 'save' }
  | { name: 'pair'; peer?: Peer; source?: 'scan' | 'paste'; problem?: string }
  | { name: 'computer' | 'diagnostics'; session: Session }
  | (WorkRoute & Scope)
export type WorkRoute =
  | { name: 'workspace' | 'changes' | 'terminals' | 'chats' }
  | { name: 'chat'; tab: Conversation }
  | { name: 'terminal'; handle: string; title: string }
  | { name: 'directory' | 'preview'; path: string }
  | { name: 'diff'; path: string; staged: boolean }
export function navigation() {
  const stack = createNavStack<Route>([{ name: 'home' }])
  const tab = signal(0)
  function root() {
    Keyboard.dismiss()
    stack.popToRoot()
    tab.set(0)
  }
  function back() {
    Keyboard.dismiss()
    stack.pop()
  }
  function push(route: Route) {
    Keyboard.dismiss()
    stack.push(route)
  }
  return { stack, tab, root, back, push }
}
export type Phone = ReturnType<typeof navigation> & {
  registry: Registry
  prefs: ReturnType<typeof preferences>
}
export type Screen = { phone: Phone }
