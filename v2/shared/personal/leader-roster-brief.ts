import { PERSONAL_BRAND } from '../app-lifecycle/identity/personal-brand'
import {
  PERSONAL_HARNESS_CATALOG,
  getLeaderSlot,
  getWorkerSlots,
  normalizeAgentSlots,
  toOrcaAgentId,
  type AgentSlotInput,
  type NormalizedAgentSlot
} from './agent-slots'

export function formatSlotDispatchHint(slot: NormalizedAgentSlot): string {
  const agent = toOrcaAgentId(slot.harness)
  const model = slot.launchConfig?.model
  const effort = slot.launchConfig?.effort
  const flags = [
    `--agent ${agent}`,
    ...(model ? [`--model ${model}`] : []),
    ...(effort ? [`--effort ${effort}`] : []),
    '--spec "<任务说明>"',
    '--from <your-handle>'
  ]
  return `${PERSONAL_BRAND.cliCommandName} orchestration worker-start ${flags.join(' ')}`
}

export function formatAgentSlotsBriefForLeader(
  slots: readonly AgentSlotInput[],
  options?: { source?: 'project' | 'global'; revision?: number }
): string {
  const normalized = normalizeAgentSlots(slots)
  const leader = getLeaderSlot(normalized)
  const workers = getWorkerSlots(normalized)
  const sourceLabel =
    options?.source === 'project'
      ? `项目专属配置（\`.sunshine/orchestration.json\` rev ${options.revision ?? 1}，覆盖全局默认）`
      : '全局默认团队配置（未设置项目级覆盖）'
  const lines: string[] = [
    '## Sunshine 两层团队配置（Leader + 一线员工）',
    `- **配置来源:** ${sourceLabel}`,
    ''
  ]
  if (leader) {
    const modelText = leader.launchConfig?.model
      ? `\`${leader.launchConfig.model}\``
      : '默认模型（由工具自身默认决定）'
    const effortText = leader.launchConfig?.effort
      ? `，思考强度: \`${leader.launchConfig.effort}\``
      : ''
    const args = leader.launchConfig?.extraArgs?.length
      ? `，附加参数: \`${leader.launchConfig.extraArgs.join(' ')}\``
      : ''
    lines.push(
      `- **Layer 1 唯一 Leader:** **${leader.name}** (\`${leader.id}\`) — 工具: ${PERSONAL_HARNESS_CATALOG[leader.harness].displayName} (\`${leader.harness}\`, sunshine agent: \`${toOrcaAgentId(leader.harness)}\`)，模型: ${modelText}${effortText}${args}`
    )
    if (leader.responsibilities) {
      lines.push(`  - 职责与能力: ${leader.responsibilities}`)
    }
    lines.push(
      '  - 同工具多实例: 必要时也可以用 Leader 所在工具派生独立的一线员工实例，各自拥有隔离会话与角色上下文。'
    )
  }

  lines.push(
    '- **Layer 2 一线员工 (Frontline Workers)**（仅 Leader 可通过 Sunshine 编排派活；一线员工内部可使用各工具自带子代理，但禁止通过 Sunshine 派生 Layer 3 或与其他一线员工直接对话）:'
  )
  if (workers.length === 0) {
    lines.push(
      '  - （当前未单独配置一线员工，可直接按需使用 Leader 所在工具派生独立 Layer 2 实例执行任务。）'
    )
  } else {
    for (const worker of workers) {
      const modelText = worker.launchConfig?.model
        ? `\`${worker.launchConfig.model}\``
        : '默认模型（不传 `--model`）'
      const effortText = worker.launchConfig?.effort
        ? `，思考强度: \`${worker.launchConfig.effort}\``
        : ''
      const args = worker.launchConfig?.extraArgs?.length
        ? `，附加参数: \`${worker.launchConfig.extraArgs.join(' ')}\``
        : ''
      lines.push(
        `  - **${worker.name}** (\`${worker.id}\`) — 工具: ${PERSONAL_HARNESS_CATALOG[worker.harness].displayName} (\`${worker.harness}\`, sunshine agent: \`${toOrcaAgentId(worker.harness)}\`)，模型: ${modelText}${effortText}${args}`
      )
      if (worker.responsibilities) {
        lines.push(`    - 职责与能力: ${worker.responsibilities}`)
      }
      lines.push(`    - 派发示例 (slotId: \`${worker.id}\`): \`${formatSlotDispatchHint(worker)}\``)
    }
  }
  return lines.join('\n')
}

export const formatAgentSlotsBriefForDictator = formatAgentSlotsBriefForLeader

export function formatOrchestrationRosterForLeader(roster: {
  source: 'project' | 'global'
  slots: readonly NormalizedAgentSlot[]
  revision: number
  workflow: readonly {
    stepId: string
    title: string
    slotId?: string
    roleId?: string
    objective: string
    acceptanceCriteria?: string
    dictatorAcceptanceCriteria?: string
  }[]
}): string {
  const base = formatAgentSlotsBriefForLeader(roster.slots, {
    source: roster.source,
    revision: roster.revision
  })
  if (roster.workflow.length === 0) {
    return base
  }
  const stepLines = roster.workflow.map((step, idx) => {
    const target = step.slotId
      ? `员工 \`${step.slotId}\``
      : step.roleId
        ? `角色 \`${step.roleId}\``
        : '由 Leader 指定员工'
    const criteria = step.acceptanceCriteria ?? step.dictatorAcceptanceCriteria
    const criteriaSuffix = criteria ? ` | 验收标准: ${criteria}` : ''
    return `  ${idx + 1}. \`${step.stepId}\` (${step.title}) — ${target} | 目标: ${step.objective}${criteriaSuffix}`
  })
  return `${base}\n\n### 项目参考步骤（可选，Leader 可按需灵活调整）\n${stepLines.join('\n')}`
}
