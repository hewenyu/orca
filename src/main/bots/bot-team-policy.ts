import { BotsDisabledError, isBotsEnabled } from '../../shared/bots-switch'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '../../shared/orca-profiles/orca-cloud-team-policy'
import { isTeamFeatureBlocked } from '../orca-profiles/cloud-auth/active-team-capabilities'
import {
  botsDisabledMessage,
  PERSONAL_PHASE1_SURFACES
} from '../../shared/personal/phase1-surface-policy'

export const BOTS_BLOCKED_BY_TEAM = 'Bots are turned off by your team.'

export function botsBlockedByTeam(): boolean {
  return !PERSONAL_PHASE1_SURFACES.bots || isTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.bots)
}

export function areHostBotsEnabled(settings: Parameters<typeof isBotsEnabled>[0]): boolean {
  return PERSONAL_PHASE1_SURFACES.bots && isBotsEnabled(settings) && !botsBlockedByTeam()
}

export function assertTeamAllowsBots(): void {
  if (!PERSONAL_PHASE1_SURFACES.bots) {
    throw new BotsDisabledError(botsDisabledMessage())
  }
  if (botsBlockedByTeam()) {
    throw new BotsDisabledError(BOTS_BLOCKED_BY_TEAM)
  }
}

export function assertHostBotsEnabled(settings: Parameters<typeof isBotsEnabled>[0]): void {
  assertTeamAllowsBots()
  if (!isBotsEnabled(settings)) {
    throw new BotsDisabledError()
  }
}
