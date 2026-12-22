import { expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { LOCAL_DESKTOP_RPC_CONFIG } from '../methods/local-desktop-rpc'

it('does not expose agent choices or chat launches to a legacy shared-bot caller', async () => {
  const dispatcher = new RpcDispatcher({
    runtime: new OrcaRuntimeService(),
    ...LOCAL_DESKTOP_RPC_CONFIG
  })
  for (const [method, params] of [
    ['bots.agentChoices', undefined],
    ['bots.session.start', { botId: 'bot-shared', agent: 'grok' }],
    ['bots.session.start', { botId: 'bot-shared', agent: 'codex' }]
  ] as const) {
    const response = await dispatcher.dispatch(
      { id: 'r1', authToken: '', method, params },
      {
        callerScope: { kind: 'bot-share', botId: 'bot-shared', accountId: 'acct-alice' },
        pairedDeviceId: 'share-device',
        clientKind: 'runtime'
      }
    )
    expect(response, method).toMatchObject({ ok: false, error: { code: 'forbidden' } })
  }
})
