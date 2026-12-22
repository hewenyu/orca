import { expect, it, vi } from 'vitest'
import type { SessionConfigOption } from '../generated/acp-protocol.generated'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { applyAcpSessionOption, writeAcpSessionOption } from '../options/acp-session-option-write'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import type { AcpStructuredSession } from '../session/acp-structured-session-contract'
import { AcpAgentError } from '../transport/acp-errors'
import { AgentSessionOptionRejectedError } from '../../native-chat/agent-session-wire/options/structured-agent-session-option-error'
import { applyAcpMessageOptions } from './acp-message-execution-options'

const FLASH = 'opencode-go/deepseek-v4.1-flash'
const MIMO = 'opencode-go/mimo-v2'

function configFor(model: string, effort: string): SessionConfigOption[] {
  const select = (id: string, category: string, currentValue: string, values: string[]) => ({
    id,
    name: id,
    category,
    type: 'select' as const,
    currentValue,
    options: values.map((value) => ({ value, name: value }))
  })
  return [
    select('model', 'model', model, [FLASH, MIMO]),
    select('effort', 'thought_level', effort, ['high', 'default'])
  ]
}

function antigravityHarness(
  model: string,
  effort: string,
  respond: (configId: string, value: string, options: AcpStructuredOptions) => SessionConfigOption[]
) {
  const spec = acpLaunchSpecFor('antigravity')!
  const options = new AcpStructuredOptions(spec.dialect)
  options.adoptSession({ configOptions: configFor(model, effort) }, 'new')
  const writes: string[] = []
  const connection = {
    setConfigOption: async (configId: string, value: string) => {
      writes.push(`${configId}=${value}`)
      return { configOptions: respond(configId, value, options) }
    },
    setModel: async () => {
      throw new Error('agy lists a model option')
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: option application reads only spec and options
  const session = { spec, options } as AcpStructuredSession
  const setOption = async (key: string, value: string): Promise<void> => {
    options.notePick(key)
    await writeAcpSessionOption(connection, options, options.write(key, value)!, {
      agent: spec.agent,
      timeoutMs: 1000,
      key,
      value
    })
  }
  const send = (requested: Parameters<typeof applyAcpMessageOptions>[1]) =>
    applyAcpMessageOptions(session, requested, setOption, () => true)
  return { options, writes, send }
}

function groupedGatewayHarness(splitFamily = false) {
  const spec = acpLaunchSpecFor('antigravity')!
  const options = new AcpStructuredOptions(spec.dialect)
  const levels = [
    { value: 'low', name: 'Low' },
    { value: 'medium', name: 'Medium' },
    { value: 'high', name: 'High' },
    { value: 'xhigh', name: 'XHigh' }
  ]
  const modelChoices = [
    { value: 'model-x-gateway', name: 'Model X' },
    { value: 'gw/other-model', name: 'Other Model' }
  ]
  if (splitFamily) {
    modelChoices.push({ value: 'model-x-max', name: 'Model X Max' })
  }
  const configForLevel = (level?: string): SessionConfigOption[] => {
    const config: SessionConfigOption[] = [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: level ? 'model-x-gateway' : 'gw/other-model',
        options: modelChoices
      }
    ]
    if (level) {
      config.push({
        id: 'thought_level',
        name: 'Thought Level',
        category: 'thought_level',
        type: 'select',
        currentValue: level,
        options: levels
      })
    }
    return config
  }
  const availableModels = levels.map(({ value, name }) => ({
    modelId: `gw/model-x:${value}`,
    name: `Model X (${name})`
  }))
  if (splitFamily) {
    availableModels.push({ modelId: 'gw/model-x:max', name: 'Model X Max (Max)' })
  }
  options.adoptSession(
    {
      configOptions: configForLevel(),
      models: {
        currentModelId: 'gw/other-model',
        availableModels: [...availableModels, { modelId: 'gw/other-model', name: 'Other Model' }]
      }
    },
    'new'
  )
  const connection = {
    setConfigOption: async (id: string, value: string) => {
      if (id === 'thought_level') {
        return { configOptions: configForLevel(value) }
      }
      if (value === 'model-x-gateway') {
        return { configOptions: configForLevel('high') }
      }
      if (!availableModels.some(({ modelId }) => modelId === value)) {
        throw new AcpAgentError(-32602, 'Invalid params', { details: `Unknown model ID: ${value}` })
      }
      return { configOptions: configForLevel(value.split(':')[1]!) }
    },
    setModel: async () => {
      throw new Error('agy lists a model option')
    }
  }
  const optionSession = { spec, options, connection }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: option application reads only spec and options.
  const session = { spec, options } as AcpStructuredSession
  const send = (effort?: string) =>
    applyAcpMessageOptions(
      session,
      { model: 'gw/model-x', effort },
      (key, value) =>
        applyAcpSessionOption(
          optionSession,
          { key, value },
          { agent: spec.agent, timeoutMs: 1000 }
        ),
      () => true
    )
  return { options, send }
}

it.each([
  { effort: undefined, expectedModel: 'gw/model-x:high' },
  { effort: 'medium', expectedModel: 'gw/model-x:medium' }
])('sends an Antigravity gateway family with effort $effort', async ({ effort, expectedModel }) => {
  const { options, send } = groupedGatewayHarness()
  await send(effort)
  expect(options.concreteModelId()).toBe(expectedModel)
})

it.each([
  {
    listing: 'flat level ids',
    choices: ['low', 'high'].map((level) => ({
      value: `gw/model-x:${level}`,
      name: `Model X (${level})`
    })),
    expected: 'gw/model-x:low'
  },
  {
    listing: 'the family id',
    choices: [{ value: 'gw/model-x', name: 'Model X' }],
    expected: 'gw/model-x'
  }
])(
  'writes an Antigravity gateway family as before when the select lists $listing',
  ({ choices, expected }) => {
    const options = new AcpStructuredOptions(acpLaunchSpecFor('antigravity')!.dialect)
    const configOptions: SessionConfigOption[] = [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: '',
        options: choices
      }
    ]
    const availableModels = ['low', 'high'].map((level) => ({
      modelId: `gw/model-x:${level}`,
      name: `Model X (${level})`
    }))
    options.adoptSession({ configOptions, models: { currentModelId: '', availableModels } }, 'new')
    expect(options.write('model', 'gw/model-x')).toEqual({
      method: 'config',
      configId: 'model',
      value: expected
    })
  }
)

it('does not silently drop an effort when an Antigravity family spans two selectors', async () => {
  const { send } = groupedGatewayHarness(true)
  await expect(send('max')).rejects.toBeInstanceOf(AgentSessionOptionRejectedError)
})

it('skips redundant model and effort writes on a new Antigravity session and idle picks', async () => {
  const { options, writes, send } = antigravityHarness(
    'gemini-4-neon',
    'high',
    (id, value, opts) => {
      const { model = 'gemini-4-neon', effort = 'high' } = opts.read().current
      return configFor(id === 'model' ? value : model, id === 'effort' ? value : effort)
    }
  )
  await expect(send({ model: 'gemini-4-neon', effort: 'high' })).resolves.toBe(true)
  expect(
    options.adoptSatisfiedWrite('model', 'gemini-4-neon', options.write('model', 'gemini-4-neon')!)
  ).toBe(true)
  expect(options.reported()).toEqual({ model: 'gemini-4-neon', effort: 'high' })
  expect(writes).toEqual([])
  await expect(send({ model: 'gemini-3.1-pro', effort: 'high' })).resolves.toBe(true)
  expect(writes).toEqual(['model=gemini-3.1-pro'])
})

it('re-applies effort after agent drift and resends after a withdrawn write', async () => {
  const { options, writes, send } = antigravityHarness(FLASH, 'high', (id, value) =>
    configFor(id === 'model' ? value : MIMO, id === 'effort' ? value : 'default')
  )
  await send({ model: FLASH, effort: 'high' })
  options.adoptConfigOptions(configFor(MIMO, 'default'))
  await send({ model: MIMO, effort: 'high' })
  expect(writes).toEqual(['effort=high'])

  writes.length = 0
  options.invalidateInput('model')
  // A mode-only notification must not clear unobservedCurrent for model.
  options.adoptCurrentMode('accept-edits')
  await send({ model: MIMO })
  expect(writes).toEqual([`model=${MIMO}`])
})

it('rejects pre-write and post-write MODEL_PLACEHOLDER enums and scrubs current model', async () => {
  const { options, writes, send } = antigravityHarness('gemini-3.1-pro', 'low', () =>
    configFor('MODEL_PLACEHOLDER_M532', 'high')
  )
  await expect(send({ model: 'MODEL_PLACEHOLDER_M532' })).rejects.toBeInstanceOf(
    AgentSessionOptionRejectedError
  )
  expect(writes).toEqual([])

  await expect(send({ model: 'gemini-4-neon', effort: 'high' })).rejects.toBeInstanceOf(
    AgentSessionOptionRejectedError
  )
  expect(options.read().current.model).toBe('gemini-3.1-pro')
  expect(options.appliedInput.has('model')).toBe(false)

  // Effort write that poisons model also invalidates appliedInput.model.
  options.adoptOwnWrite('model', 'gemini-3.1-pro')
  await expect(send({ model: 'gemini-3.1-pro', effort: 'high' })).rejects.toBeInstanceOf(
    AgentSessionOptionRejectedError
  )
  expect(options.appliedInput.has('model')).toBe(false)

  options.adoptOwnWrite('model', 'gemini-3.1-pro')
  options.adoptConfigOptions(configFor('MODEL_PLACEHOLDER_M532', 'high'))
  expect(options.read().current.model).toBeUndefined()
  expect(options.appliedInput.has('model')).toBe(false)
})

it('avoids reading option catalogs on restored sessions without unlistedChatModel', async () => {
  const spec = acpLaunchSpecFor('antigravity')!
  const options = new AcpStructuredOptions(spec.dialect)
  options.adoptSession({ configOptions: configFor(FLASH, 'high') }, 'loaded')
  const readSpy = vi.spyOn(options, 'read')
  const writes: string[] = []
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: option application reads only spec and options
  const session = { spec, options } as AcpStructuredSession
  const setOption = async (key: string, value: string): Promise<void> => {
    writes.push(`${key}=${value}`)
  }

  for (let turn = 0; turn < 3; turn += 1) {
    await expect(
      applyAcpMessageOptions(session, { model: FLASH, effort: 'high' }, setOption, () => true)
    ).resolves.toBe(true)
  }
  expect(readSpy).toHaveBeenCalledTimes(0)
  expect(writes).toEqual([])
})
