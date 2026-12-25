import { Experimental } from './experiments/Experimental'
import { Keyboard } from '../shortcuts/Keyboard'
import { GitReview } from './source/GitReview'
import { Mobile } from './mobile/Mobile'
import { Orchestration } from './team/Orchestration'
import { Chat } from './Chat'
import { Agents } from './AgentsPage'
import { TerminalPage } from './Terminal'
import type { ShellProps } from '../shell/desktop'
import type { Project } from '../shell/catalog'
import { NotificationsPage } from './Notifications'
import { Privacy } from './Privacy'
import { ProjectSettings } from './project/Hub'
import { Workspaces } from './Workspaces'
import { General } from './General'
import { Appearance } from './Appearance'
import type { Route } from './routes'

export function Content(props: ShellProps & { route: Route; project?: Project }) {
  const { app, route } = props
  switch (route.page) {
    case 'experimental':
      return <Experimental app={app} />
    case 'keyboard':
      return <Keyboard app={app} />
    case 'git':
      return <GitReview app={app} />
    case 'mobile':
      return <Mobile app={app} />
    case 'chat':
      return <Chat app={app} />
    case 'agents':
      return <Agents app={app} />
    case 'orchestration':
      return <Orchestration app={app} />
    case 'general':
      return <General app={app} />
    case 'appearance':
      return <Appearance app={app} />
    case 'workspaces':
      return <Workspaces app={app} />
    case 'terminal':
      return <TerminalPage app={app} />
    case 'notifications':
      return <NotificationsPage app={app} />
    case 'privacy':
      return <Privacy app={app} />
    case 'project':
      return <ProjectSettings app={app} project={props.project} page={route.detail} />
  }
}
