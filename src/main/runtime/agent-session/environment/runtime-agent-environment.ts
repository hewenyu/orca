import type { CommitMessageAgentEnvironmentResolvers } from '../../../text-generation/execution/commit-message-agent-environment'

/** The shell provider is installed after runtime construction, before any CLI launches. */
export class RuntimeAgentEnvironment {
  private commitMessageAgentEnvironment?: CommitMessageAgentEnvironmentResolvers

  setCommitMessageAgentEnvironment(resolvers: CommitMessageAgentEnvironmentResolvers): void {
    this.commitMessageAgentEnvironment = resolvers
  }

  getCommitMessageAgentEnvironment(): CommitMessageAgentEnvironmentResolvers | undefined {
    return this.commitMessageAgentEnvironment
  }
}
