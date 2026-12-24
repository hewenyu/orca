import { describe, expect, it } from 'vitest'
import {
  PERSONAL_PHASE1_SURFACES,
  PERSONAL_SUPPORTED_TUI_AGENTS,
  PHASE1_STRIPPED_SURFACE_CODE,
  aiProviderAccountsDisabledMessage,
  automationsDisabledMessage,
  botsDisabledMessage,
  claudeAgentTeamsDisabledMessage,
  computerUseDisabledMessage,
  embeddedBrowserDisabledMessage,
  externalTaskIntegrationsDisabledMessage,
  isSettingsSectionStrippedInPhase1,
  isSupportedPersonalTuiAgent,
  mcpManagementDisabledMessage,
  mobileEmulatorDisabledMessage,
  orcaCloudAccountDisabledMessage,
  pluginsDisabledMessage,
  remoteDispatchDisabledMessage,
  remotePairingDisabledMessage,
  statsPageDisabledMessage,
  telemetryAndCloudDiagnosticsDisabledMessage,
  unsupportedPersonalAgentMessage,
  voiceDictationDisabledMessage
} from './phase1-surface-policy'

describe('Phase 1 stripped surface policy', () => {
  it('marks all Phase 1 stripped surfaces as disabled while keeping mobile remote control enabled', () => {
    expect(PERSONAL_PHASE1_SURFACES).toEqual({
      mobileRemoteControl: true,
      mobileEmulator: false,
      remotePairingAndDispatch: false,
      workerToWorkerChat: false,
      nestedLayer3Orchestration: false,
      embeddedBrowser: false,
      aiProviderAccounts: false,
      mcpManagement: false,
      orcaCloudAccount: false,
      osKeychainIntegration: false,
      computerUse: false,
      automations: false,
      bots: false,
      claudeAgentTeams: false,
      externalTaskIntegrations: false,
      plugins: false,
      voiceDictation: false,
      statsPage: false,
      telemetryAndCloudDiagnostics: false
    })
    expect(PHASE1_STRIPPED_SURFACE_CODE).toBe('phase1_surface_disabled')
  })

  it('restricts supported agents to antigravity, claude, and codex only', () => {
    expect(PERSONAL_SUPPORTED_TUI_AGENTS).toEqual(['antigravity', 'claude', 'codex'])
    expect(isSupportedPersonalTuiAgent('antigravity')).toBe(true)
    expect(isSupportedPersonalTuiAgent('claude')).toBe(true)
    expect(isSupportedPersonalTuiAgent('codex')).toBe(true)
    for (const removed of ['cursor', 'gemini', 'opencode', 'aider', 'pi', 'amp', 'droid']) {
      expect(isSupportedPersonalTuiAgent(removed)).toBe(false)
    }
    expect(unsupportedPersonalAgentMessage('cursor')).toContain('antigravity')
  })

  it('strips remote, emulator, browser, computer-use, automations, bots, ai accounts, mcp, and cloud sections while keeping core local IDE and mobile sections', () => {
    for (const stripped of [
      'servers',
      'ssh',
      'mobile-emulator',
      'browser',
      'computer-use',
      'automations',
      'bots',
      'accounts',
      'mcp-servers',
      'orca-account',
      'artifacts',
      'shared-links',
      'share-skills',
      'integrations',
      'integrations-jira',
      'integrations-linear',
      'jira',
      'bot:default',
      'tasks',
      'linear',
      'plugins',
      'voice',
      'stats',
      'privacy'
    ]) {
      expect(isSettingsSectionStrippedInPhase1(stripped)).toBe(true)
    }
    for (const kept of ['general', 'agents', 'orchestration', 'git', 'terminal', 'mobile']) {
      expect(isSettingsSectionStrippedInPhase1(kept)).toBe(false)
    }
  })

  it('produces actionable refusal messages for stripped surfaces', () => {
    expect(remoteDispatchDisabledMessage('build-box')).toContain('--on build-box')
    expect(remotePairingDisabledMessage()).toContain('Sunshine Phase 1')
    expect(embeddedBrowserDisabledMessage()).toContain('Embedded Browser')
    expect(mobileEmulatorDisabledMessage()).toContain('Mobile Emulator')
    expect(aiProviderAccountsDisabledMessage()).toContain('AI Provider Account Management')
    expect(mcpManagementDisabledMessage()).toContain('MCP server management')
    expect(orcaCloudAccountDisabledMessage()).toContain('Orca Cloud')
    expect(computerUseDisabledMessage()).toContain('Computer Use')
    expect(automationsDisabledMessage()).toContain('Automations')
    expect(botsDisabledMessage()).toContain('Bots')
    expect(claudeAgentTeamsDisabledMessage()).toContain('Claude Agent Teams')
    expect(externalTaskIntegrationsDisabledMessage()).toContain('External task integrations')
    expect(pluginsDisabledMessage()).toContain('plugin system')
    expect(voiceDictationDisabledMessage()).toContain('voice dictation')
    expect(statsPageDisabledMessage()).toContain('Stats')
    expect(telemetryAndCloudDiagnosticsDisabledMessage()).toContain('Cloud telemetry')
  })
})
