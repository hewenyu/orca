import { PERSONAL_BRAND } from '../../../../../shared/app-lifecycle/identity/personal-brand'

export const ORCA_CLI_SKILL_NAME = PERSONAL_BRAND.cliSkillName
export const COMPUTER_USE_SKILL_NAME = 'orca-computer-use'
export const ORCHESTRATION_SKILL_NAME = PERSONAL_BRAND.orchestrationSkillName
export const EPHEMERAL_VMS_SKILL_NAME = 'orca-per-workspace-env'
export const ORCA_LINEAR_SKILL_NAME = 'orca-linear'
export const LINEAR_TICKETS_SKILL_NAME = 'linear-tickets'
export const LINEAR_AGENT_SKILL_NAMES = [ORCA_LINEAR_SKILL_NAME, LINEAR_TICKETS_SKILL_NAME] as const
