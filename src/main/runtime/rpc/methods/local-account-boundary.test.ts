import { expect, it } from 'vitest'
import { createRepoUpdateSchema } from '../../../../shared/rpc-contract/projects/repo-update-params'
import { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { DEFAULT_RPC_DISPATCH_CONFIG } from './eager-rpc-method-registry'
import { LOCAL_DESKTOP_RPC_CONFIG } from './local-desktop-rpc'
import { ALL_RPC_METHODS } from './rpc-method-registry'

it('strips legacy GitHub identities and browser profiles from repo updates', () => {
  const { updates } = createRepoUpdateSchema({}).parse({
    updates: {
      ghAccount: { login: 'retired', host: 'github.com' },
      browserProfileId: 'old-profile',
      externalWorktreeVisibility: 'show'
    }
  })
  expect(updates).toMatchObject({ externalWorktreeVisibility: 'show' })
  expect(updates).not.toHaveProperty('browserProfileId')
  expect(updates).not.toHaveProperty('ghAccount')
})

it('rejects legacy sign-in, account, quota and connector requests before they reach a handler', async () => {
  const runtime = new OrcaRuntimeService()
  const dispatchers = [
    new RpcDispatcher({ runtime, ...LOCAL_DESKTOP_RPC_CONFIG }),
    new RpcDispatcher({ runtime, ...DEFAULT_RPC_DISPATCH_CONFIG }),
    new RpcDispatcher({ runtime, methods: ALL_RPC_METHODS })
  ]
  for (const method of [
    'orcaAccount.status',
    'orcaAccount.signIn.start',
    'accounts.list',
    'accounts.beginClaudeSignIn',
    'accounts.addCodexFromHome',
    'accounts.antigravityReadCurrent',
    'usage.call',
    'agentSession.accountUsage',
    'agentSession.signInEnv',
    'agentSession.cancelUsageLimitContinue',
    'agentSession.resumeUsageLimitContinue',
    'google.client.export',
    'google.signIn.start',
    'bots.composio.setKey',
    'mcpServers.list',
    'mcpServers.signIn.start',
    'pairing.getEndpoints',
    'pairing.listDevices',
    'pairing.revokeDevice',
    'pairing.createOffer',
    'bots.googleSetup.start',
    'bots.session.start',
    'bots.agentChoices',
    'browser.tabCreate',
    'browser.tabList',
    'network.browserTunnel',
    'network.portForward',
    'desktopBrowserBridge.connect',
    'browser.open',
    'pairing.provisionRelay',
    'host.declareAccount',
    'host.declareClient'
  ]) {
    for (const dispatcher of dispatchers) {
      const reply = await dispatcher.dispatch({
        id: 'old-client',
        authToken: '',
        method,
        params: {}
      })
      expect(reply, method).toMatchObject({ ok: false, error: { code: 'method_not_found' } })
    }
  }
})
