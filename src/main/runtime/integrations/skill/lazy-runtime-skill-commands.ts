import type {
  RuntimeSkillCommandHost,
  RuntimeSkillCommandOwner
} from './runtime-skill-command-contract'

export class LazyRuntimeSkillCommands implements RuntimeSkillCommandOwner {
  constructor(private readonly host: RuntimeSkillCommandHost) {}

  async planLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandOwner['planLocalBundledSkills']>
  ) {
    const { planLocalBundledSkills } = await import('./runtime-bundled-skill-install')
    return planLocalBundledSkills(this.host, ...args)
  }

  async executeLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandOwner['executeLocalBundledSkills']>
  ) {
    const { executeLocalBundledSkills } = await import('./runtime-bundled-skill-install')
    return executeLocalBundledSkills(this.host, ...args)
  }

  async autoUpdateLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandOwner['autoUpdateLocalBundledSkills']>
  ) {
    const { autoUpdateLocalBundledSkills } = await import('./runtime-bundled-skill-install')
    return autoUpdateLocalBundledSkills(this.host, ...args)
  }

  async resolveSkillDiscoveryProviderRoots(
    ...args: Parameters<RuntimeSkillCommandOwner['resolveSkillDiscoveryProviderRoots']>
  ) {
    const { resolveSkillDiscoveryProviderRoots } = await import('./runtime-skill-install-authority')
    return resolveSkillDiscoveryProviderRoots(this.host, ...args)
  }
}
