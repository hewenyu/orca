import { GroupForm } from '../folders/GroupForm'
/* oxlint-disable react/jsx-no-undef -- NSH supplies Each. */
import { Details } from '../skills/Details'
import { EnlargedCode } from '../settings/mobile/Code'
import { Installation } from '../skills/Bundled'
import { reduceEffects } from '../settings/device'
import { Activity } from './Sections'
import { elevation } from '../ui/surfaces'
import { View, computed, token, windowSize } from 'nsh'
import type { ShellProps, Surface } from './desktop'
import { AddProject, CreateProject, BrowseProject } from '../workspaces/ProjectForms'
import { CreateWorkspace } from '../workspaces/CreateWorkspace'
import { CreateReview } from '../review/Blocker'
import { PortsPopover } from '../inspector/Ports'
import { QuickCommands } from '../console/QuickCommands'
import { Jump } from '../workspaces/Jump'
import { Palette } from '../workspaces/Palette'
import { Cleanup } from '../settings/ManualCleanup'
import {
  Confirm,
  EditName,
  Floating,
  Onboarding,
  Resources,
  SecuritySurface
} from './UtilityDialogs'

function Body(props: ShellProps & { value: Surface }) {
  const { app, value } = props
  switch (value.kind) {
    case 'mobile-qr':
      return <EnlargedCode app={app} matrix={value.matrix} endpoint={value.endpoint} />
    case 'skill':
      return <Details app={app} value={value} />
    case 'skill-install':
      return <Installation app={app} plan={value.plan} apply={value.apply} />
    case 'review':
      return (
        <CreateReview
          app={app}
          eligibility={value.eligibility}
          target={value.target}
          refresh={value.refresh}
        />
      )
    case 'attention':
      return (
        <View
          testID="attention-popover"
          class="bg-popover"
          style={{
            position: 'absolute',
            bottom: 30,
            left: 10,
            width: Math.min(370, windowSize().width - 20),
            height: Math.min(420, windowSize().height - 64),
            borderRadius: 12,
            padding: 8,
            borderWidth: 1,
            borderColor: token('border'),
            boxShadow: elevation.floating
          }}
        >
          <Activity app={app} />
        </View>
      )
    case 'ports':
      return <PortsPopover app={app} />
    case 'add':
      return <AddProject app={app} />
    case 'browse':
      return <BrowseProject app={app} />
    case 'clone':
    case 'create':
      return <CreateProject app={app} clone={value.kind === 'clone'} />
    case 'group':
      return <GroupForm app={app} path={value.path} />
    case 'tree':
      return <CreateWorkspace app={app} project={value.project} parent={value.parent} />
    case 'title':
    case 'rename':
      return <EditName app={app} value={value} />
    case 'confirm':
      return <Confirm app={app} value={value} />
    case 'omnibox':
      return <Palette app={app} group={value.group} point={value.point} mode={value.kind} />
    case 'jump':
      return <Jump app={app} />
    case 'commands':
      return <QuickCommands app={app} target={value.target} />
    case 'quick':
      return <Palette app={app} mode={value.kind} query={value.query} />
    case 'resource':
      return <Resources app={app} />
    case 'security':
      return <SecuritySurface app={app} />
    case 'cleanup':
      return <Cleanup app={app} />
    case 'onboarding':
      return <Onboarding app={app} />
    case 'floating':
      return <Floating app={app} />
  }
}
export function Surfaces(props: ShellProps) {
  const app = props.app
  const layers = computed(() => {
    const value = app.surface()
    return value ? [value] : []
  })
  const shade = () => !['add', 'omnibox', 'ports', 'attention'].includes(app.surface()?.kind ?? '')
  return (
    <Each of={layers()}>
      {(layer) => (
        <View class="absolute inset-0 items-center justify-center" style={{ zIndex: 20 }}>
          <View
            class="absolute inset-0"
            testID="scrim"
            style={{
              backgroundColor: shade() ? '#0000008c' : 'transparent',
              backdropFilter: shade() && !reduceEffects() ? 'blur(3px)' : 'none'
            }}
            onPress={() => {
              if (!app.busy()) {
                app.surface.set(null)
              }
            }}
          />
          <Body app={app} value={layer()} />
        </View>
      )}
    </Each>
  )
}
