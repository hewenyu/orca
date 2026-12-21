import { describe, expect, it } from 'vitest'
import { PERSONAL_PHASE1_SURFACES } from '../../../../../shared/personal/phase1-surface-policy'
import { buildRunTargetRows } from './run-target-options'

const QUERIES = [
  ['NFC', 'café'.normalize('NFC')],
  ['NFD', 'café'.normalize('NFD')],
  ['ASCII', 'cafe']
] as const

describe('buildRunTargetRows', () => {
  const hostOptions = [
    {
      id: 'h1',
      hostId: 'local' as const,
      label: 'Local machine',
      detail: '~/Projects/Café-app'.normalize('NFD'),
      searchText: undefined,
      available: true
    }
  ]
  const recipes = [{ id: 'r1', name: 'Café VM'.normalize('NFD'), create: 'echo create' }]

  it.each(QUERIES)('finds a host whose detail is stored NFD with a %s query', (_, query) => {
    const result = buildRunTargetRows({ hostOptions, recipes: [], query, hasAddHost: false })
    expect(result.rows.map((row) => row.key)).toEqual(['host:h1'])
  })

  it.each(QUERIES)('finds a recipe whose name is stored NFD with a %s query', (_, query) => {
    const result = buildRunTargetRows({ hostOptions: [], recipes, query, hasAddHost: false })
    expect(result.matchedRecipes.map((recipe) => recipe.id)).toEqual(['r1'])
    expect(result.rows.map((row) => row.key)).toEqual(['per-workspace-env'])
  })

  it('hides remote hosts and add/manage host actions when remote pairing is disabled', () => {
    const result = buildRunTargetRows({
      hostOptions: [
        ...hostOptions,
        {
          id: 'ssh-1',
          hostId: 'ssh:host-1' as const,
          label: 'Remote box',
          detail: 'user@remote',
          available: true
        }
      ],
      recipes: [],
      query: '',
      hasAddHost: true,
      hasManageHosts: true
    })
    if (!PERSONAL_PHASE1_SURFACES.remotePairingAndDispatch) {
      expect(result.rows.map((row) => row.key)).toEqual(['host:h1'])
    }
  })
})
