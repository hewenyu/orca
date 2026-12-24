import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'
import { RuntimeClientError } from '../runtime/connection/types'

export type BundledSkillGuideReference = {
  name: string
  markdown: string
}

export type BundledSkillGuide = {
  name: string
  description: string
  markdown: string
  aliases: readonly string[]
  references: readonly BundledSkillGuideReference[]
}

const BOT_ORCA_CLI_REFERENCES: ReadonlySet<string> = new Set([
  'bot-import',
  'bots',
  'composio',
  'google-setup',
  'google',
  'items',
  'slack-cards',
  'slack',
  'takeover'
])

const RETIRED_UPSTREAM_SKILLS: ReadonlySet<string> = new Set([
  'orca-cli',
  'orca-per-workspace-env',
  'orchestration'
])

function isGuideEnabledInPhase1(name: string): boolean {
  if (RETIRED_UPSTREAM_SKILLS.has(name)) {
    return false
  }
  if (!PERSONAL_PHASE1_SURFACES.computerUse && name === 'orca-computer-use') {
    return false
  }
  if (
    !PERSONAL_PHASE1_SURFACES.externalTaskIntegrations &&
    (name === 'jira-tickets' ||
      name === 'orca-jira' ||
      name === 'linear-tickets' ||
      name === 'orca-linear')
  ) {
    return false
  }
  return true
}

function isReferenceEnabledInPhase1(guideName: string, referenceName: string): boolean {
  if (guideName !== 'sunshine-cli') {
    return true
  }
  if (
    !PERSONAL_PHASE1_SURFACES.orcaCloudAccount &&
    (referenceName === 'artifacts' || referenceName === 'skill-sharing')
  ) {
    return false
  }
  if (!PERSONAL_PHASE1_SURFACES.automations && referenceName === 'automations') {
    return false
  }
  if (!PERSONAL_PHASE1_SURFACES.bots && BOT_ORCA_CLI_REFERENCES.has(referenceName)) {
    return false
  }
  return true
}

function canonicalGuides(guides: readonly BundledSkillGuide[]): BundledSkillGuide[] {
  return guides
    .filter((guide) => isGuideEnabledInPhase1(guide.name))
    .map((guide) => ({
      ...guide,
      references: guide.references.filter((reference) =>
        isReferenceEnabledInPhase1(guide.name, reference.name)
      )
    }))
    .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
}

/** Defer the large guide table so unrelated commands avoid its startup cost. */
export async function loadCanonicalGuides(): Promise<BundledSkillGuide[]> {
  const { BUNDLED_SKILL_GUIDES } = await import('./bundled-skill-guides.js')
  return canonicalGuides(BUNDLED_SKILL_GUIDES)
}

export function requireTopic(
  flags: Map<string, string | boolean>,
  guides: BundledSkillGuide[]
): BundledSkillGuide {
  const availableTopics = guides.map((guide) => guide.name).join(', ')
  const topic = flags.get('topic')
  if (typeof topic !== 'string' || topic.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Missing skill topic. Available topics: ${availableTopics}`
    )
  }
  // Installed stubs can retain old topics indefinitely, so aliases must remain valid lookup keys.
  const guideByTopic = new Map<string, BundledSkillGuide>(
    guides.flatMap((guide) => [guide.name, ...guide.aliases].map((name) => [name, guide]))
  )
  const guide = guideByTopic.get(topic)
  if (!guide) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown skill topic "${topic}". Available topics: ${availableTopics}`
    )
  }
  return guide
}
