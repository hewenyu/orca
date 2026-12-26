import { PERSONAL_PHASE1_SURFACES } from '../../personal/phase1-surface-policy'
import {
  FEATURE_WALL_TILES,
  isFeatureWallMediaTile,
  type FeatureWallMediaTile,
  type FeatureWallMediaTileId
} from './feature-wall-tiles'

export type FeatureWallWorkflowId =
  | 'tasks'
  | 'workspaces'
  | 'agents-orchestration'
  | 'workbench'
  | 'review'

export type FeatureWallWorkflow = {
  id: FeatureWallWorkflowId
  title: string
  meta: string
  lede: string
  primaryTileId: FeatureWallMediaTileId
  relatedTileIds: readonly FeatureWallMediaTileId[]
  docsUrl: string
}

export const FEATURE_WALL_WORKFLOWS: readonly FeatureWallWorkflow[] = [
  {
    id: 'workspaces',
    title: 'Workspaces',
    meta: 'Isolated work · Context kept together',
    lede: 'Sunshine splits each task into an isolated workspace so agents can run in parallel.',
    primaryTileId: 'tile-01',
    relatedTileIds: ['tile-10'],
    docsUrl: 'https://github.com/hewenyu/orca'
  },
  ...(PERSONAL_PHASE1_SURFACES.externalTaskIntegrations
    ? [
        {
          id: 'tasks' as const,
          title: 'Tasks',
          meta: 'GitHub · Linear',
          lede: 'Start work directly from GitHub or Linear.',
          primaryTileId: 'tile-03' as const,
          relatedTileIds: [] as const,
          docsUrl: 'https://github.com/hewenyu/orca'
        }
      ]
    : []),
  {
    id: 'agents-orchestration',
    title: 'Agents',
    meta: PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? 'Agents · Usage · Sunshine CLI'
      : 'Agents · Sunshine CLI',
    lede: PERSONAL_PHASE1_SURFACES.automations
      ? 'Run several agents at once, track their progress, and let automation drive Sunshine when it helps.'
      : 'Run several agents at once, track their progress, and coordinate work with Sunshine CLI.',
    primaryTileId: 'tile-04',
    relatedTileIds: PERSONAL_PHASE1_SURFACES.aiProviderAccounts
      ? ['tile-11', 'tile-09']
      : ['tile-09'],
    docsUrl: 'https://github.com/hewenyu/orca'
  },
  {
    id: 'workbench',
    title: 'Workbench',
    meta: PERSONAL_PHASE1_SURFACES.embeddedBrowser
      ? 'Terminal · Editor · Browser · Files'
      : 'Terminal · Editor · Files',
    lede: 'Bring your terminal setup into Sunshine, then split panes to keep servers, tests, logs, and agents running side by side.',
    primaryTileId: 'tile-02',
    relatedTileIds: PERSONAL_PHASE1_SURFACES.embeddedBrowser
      ? ['tile-07', 'tile-05', 'tile-12']
      : ['tile-07', 'tile-12'],
    docsUrl: 'https://github.com/hewenyu/orca'
  },
  {
    id: 'review',
    title: 'Code Review',
    meta: 'Diffs · Comments · PRs',
    lede: 'Review what changed, leave focused feedback, and send it back to the agent.',
    primaryTileId: 'tile-08',
    relatedTileIds: [],
    docsUrl: 'https://github.com/hewenyu/orca'
  }
] as const

export const FEATURE_WALL_WORKFLOW_IDS = FEATURE_WALL_WORKFLOWS.map(
  (w) => w.id
) as readonly FeatureWallWorkflowId[]

const TILE_BY_ID = new Map(
  FEATURE_WALL_TILES.filter(isFeatureWallMediaTile).map((tile) => [tile.id, tile])
)

export function getFeatureWallMediaTile(id: FeatureWallMediaTileId): FeatureWallMediaTile | null {
  return TILE_BY_ID.get(id) ?? null
}

export const DEFAULT_FEATURE_WALL_WORKFLOW_ID: FeatureWallWorkflowId = 'workspaces'
