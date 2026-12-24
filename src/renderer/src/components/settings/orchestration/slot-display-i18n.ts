import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export function localizeSlotName(name: string, t: Translate = translate): string {
  switch (name) {
    case '项目 Leader':
      return t('settings.personalOrchestration.defaults.projectLeaderName', 'Project Leader')
    case '全栈开发员工':
      return t(
        'settings.personalOrchestration.defaults.fullStackWorkerName',
        'Full-Stack Developer'
      )
    case '代码审计员工':
      return t('settings.personalOrchestration.defaults.codeAuditWorkerName', 'Code Auditor')
    case '通用一线员工':
      return t(
        'settings.personalOrchestration.defaults.generalWorkerName',
        'General Frontline Worker'
      )
    case '全栈 Leader':
      return t('settings.personalOrchestration.defaults.fullStackLeaderName', 'Full-Stack Leader')
    case '审计 Leader':
      return t('settings.personalOrchestration.defaults.auditLeaderName', 'Audit Leader')
    default:
      return name
  }
}

export function localizeSlotResponsibilities(
  responsibilities: string,
  t: Translate = translate
): string {
  switch (responsibilities) {
    case '作为项目唯一 Layer 1 Leader 与主沟通入口：与用户沟通需求、拆分任务，并按一线员工的能力与职责通过 Sunshine 编排直接派活、跟踪进度与验收交付物。':
      return t(
        'settings.personalOrchestration.defaults.projectLeaderResponsibilities',
        'Sole Layer 1 Leader and main point of contact for the project: clarify requirements with the user, break down tasks, dispatch work to frontline workers via Sunshine orchestration by capability and responsibility, track progress, and review deliverables.'
      )
    case '作为 Layer 2 一线开发员工：负责功能实现、代码重构、缺陷修复与必要的本地验证。':
      return t(
        'settings.personalOrchestration.defaults.fullStackWorkerResponsibilities',
        'Layer 2 frontline developer: handle feature implementation, code refactoring, bug fixes, and necessary local verification.'
      )
    case '作为 Layer 2 一线审计员工：负责只读对抗审计、边界缺陷复现、不变量核验与回归风险评估。':
      return t(
        'settings.personalOrchestration.defaults.codeAuditWorkerResponsibilities',
        'Layer 2 frontline auditor: perform read-only adversarial audits, reproduce edge-case bugs, verify invariants, and assess regression risks.'
      )
    case '作为 Layer 2 一线员工：负责按 Leader 派发完成需求调研、方案设计与跨模块协作执行。':
      return t(
        'settings.personalOrchestration.defaults.generalWorkerResponsibilities',
        'Layer 2 frontline worker: handle requirement research, solution design, and cross-module execution as dispatched by the Leader.'
      )
    case '作为项目唯一 Layer 1 Leader（全栈主控）：与用户沟通需求、拆分任务，并按一线员工的能力与职责通过 Sunshine 编排直接派活、跟踪进度与验收交付物。':
      return t(
        'settings.personalOrchestration.defaults.fullStackLeaderResponsibilities',
        'Sole Layer 1 Leader (Full-Stack Lead): clarify requirements with the user, break down tasks, dispatch work to frontline workers via Sunshine orchestration by capability and responsibility, track progress, and review deliverables.'
      )
    case '作为项目唯一 Layer 1 Leader（质量主控）：与用户沟通需求、拆分任务，并统筹一线员工把控边界质量、缺陷复现与交付验收。':
      return t(
        'settings.personalOrchestration.defaults.auditLeaderResponsibilities',
        'Sole Layer 1 Leader (Quality Lead): clarify requirements with the user, break down tasks, and coordinate frontline workers on edge-case quality, bug reproduction, and deliverable acceptance.'
      )
    default:
      return responsibilities
  }
}

export function commitLocalizedSlotText(
  draft: string,
  stored: string,
  localizedBaseline: string
): string | null {
  const trimmed = draft.trim()
  if (trimmed === localizedBaseline.trim() || trimmed === stored.trim()) {
    return null
  }
  return trimmed
}
