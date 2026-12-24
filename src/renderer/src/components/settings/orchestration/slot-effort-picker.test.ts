import { describe, expect, it } from 'vitest'
import { reconcileSlotEffortForModel } from './slot-effort-picker'
import type { HarnessCatalogModel } from './use-harness-model-catalog'

describe('reconcileSlotEffortForModel', () => {
  it('falls through to static catalog and clears effort when matchedLive has unknown empty efforts for Claude haiku', () => {
    const result = reconcileSlotEffortForModel({
      harness: 'claude',
      nextModel: 'haiku',
      currentEffort: 'high',
      liveModels: [
        {
          id: 'haiku',
          label: 'Haiku',
          isDefault: false,
          efforts: [],
          effortsKnown: false
        }
      ]
    })

    expect(result).toBeUndefined()
  })

  it('preserves valid effort and clears unsupported effort via static catalog when matchedLive has effortsKnown: false', () => {
    const liveModels: readonly HarnessCatalogModel[] = [
      {
        id: 'opus',
        label: 'Opus',
        isDefault: false,
        efforts: [],
        effortsKnown: false
      }
    ]

    expect(
      reconcileSlotEffortForModel({
        harness: 'claude',
        nextModel: 'opus',
        currentEffort: 'high',
        liveModels
      })
    ).toBe('high')

    expect(
      reconcileSlotEffortForModel({
        harness: 'claude',
        nextModel: 'opus',
        currentEffort: 'minimal',
        liveModels
      })
    ).toBeUndefined()
  })

  it('preserves effort for an unknown custom model when live efforts are unknown and not in static catalog', () => {
    expect(
      reconcileSlotEffortForModel({
        harness: 'claude',
        nextModel: 'claude-custom-preview',
        currentEffort: 'high',
        liveModels: [
          {
            id: 'claude-custom-preview',
            label: 'Custom Preview',
            isDefault: false,
            efforts: [],
            effortsKnown: false
          }
        ]
      })
    ).toBe('high')
  })
})
