import { expect, it } from 'vitest'
import { getAgentModelProbeSpec } from '../../../shared/agent-session/options/model-catalog/agent-model-probe-spec'
import { finalizeModelDiscoveryOutput } from './commit-message-model-discovery-policy'

// A shell function colors the tab and titles it, then starts the agent, whose listing ends that line.
const COMMAND_ESCAPES = '\u001b]1337;SetColors=tab=ff0000\u0007\u001b]0;my agent\u0007'

it.each(['stdout', 'stderr'])('reads agy model IDs after terminal escapes on %s', (stream) => {
  const spec = getAgentModelProbeSpec('antigravity')
  const listing = `${COMMAND_ESCAPES}test-model\tExample model\nsecond-id\tAnother model\n`
  const result =
    spec &&
    finalizeModelDiscoveryOutput(
      spec,
      stream === 'stdout' ? listing : '',
      stream === 'stderr' ? listing : '',
      0
    )
  expect(result?.success && result.catalogOrigin).toBe('probe')
  expect(result?.success && result.models.map((model) => model.id)).toEqual([
    'test-model',
    'second-id'
  ])
})
