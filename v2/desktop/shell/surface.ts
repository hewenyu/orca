import type { BitMatrix } from 'qrcode'
import type { SkillDetail } from '../skills/Details'
import type { InstallPlan } from '../skills/operations'
import type { NewReview } from '../review/Blocker'
import type { Target } from '../console/commands'
import type { Project, Workspace } from './catalog'
export type Surface =
  | {
      kind:
        | 'ports'
        | 'attention'
        | 'add'
        | 'browse'
        | 'create'
        | 'clone'
        | 'jump'
        | 'onboarding'
        | 'resource'
        | 'cleanup'
        | 'security'
        | 'floating'
    }
  | { kind: 'mobile-qr'; deviceId: string; endpoint: string; matrix: BitMatrix }
  | ({ kind: 'skill' } & SkillDetail)
  | { kind: 'skill-install'; plan: InstallPlan; apply: () => Promise<void> }
  | { kind: 'quick'; query?: string }
  | ({ kind: 'review' } & NewReview)
  | { kind: 'commands'; target: Target }
  | { kind: 'tree'; project: Project; parent?: Workspace }
  | { kind: 'group'; path: string }
  | { kind: 'rename'; tree: Workspace }
  | { kind: 'omnibox'; group: string; point?: { x: number; y: number } }
  | {
      kind: 'confirm'
      title: string
      description: string
      action: string
      danger?: boolean
      run: () => Promise<unknown>
    }
  | { kind: 'title'; title: string; initial: string; save: (text: string) => Promise<unknown> }
