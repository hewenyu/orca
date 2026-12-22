import { describe, expect, it } from 'vitest'
import { SettingsUpdate } from '../rpc-contract/client-ui/client-settings-params'
import {
  projectHostOwnedSettings,
  resolveHostOwnedSetting,
  settingScope
} from './host-owned-settings'

describe('host-owned settings schema and projection', () => {
  it('declares experimentalSlackQuestionCards as host-owned with false default and strict RPC update shape', () => {
    expect(settingScope('experimentalSlackQuestionCards')).toBe('host')
    expect(resolveHostOwnedSetting({}, 'experimentalSlackQuestionCards')).toBe(false)
    expect(
      resolveHostOwnedSetting(
        { experimentalSlackQuestionCards: true },
        'experimentalSlackQuestionCards'
      )
    ).toBe(true)

    const projected = projectHostOwnedSettings({
      experimentalSlackQuestionCards: true,
      pausedAccounts: { claude: ['old-profile'] },
      automaticAccountSwitching: true,
      nestedWorkerMaxDepth: 8
    })
    for (const key of [
      'experimentalSlackQuestionCards',
      'pausedAccounts',
      'automaticAccountSwitching',
      'experimentalAccountSwitching',
      'nestedWorkerMaxDepth',
      'linear',
      'bitbucket',
      'jira'
    ]) {
      expect(projected).not.toHaveProperty(key)
      expect(projected.hostSettingWrites).not.toContain(key)
    }

    expect(SettingsUpdate.parse({ experimentalSlackQuestionCards: true })).toEqual({
      experimentalSlackQuestionCards: true
    })
    expect(() => SettingsUpdate.parse({ experimentalSlackQuestionCards: 'yes' })).toThrow()
  })
})
