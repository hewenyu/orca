import { execFileSync } from 'node:child_process'

// Pin official skill installs to the full build commit so installed and bundled skills agree on every channel.
export function resolveBuildSourceCommit(env = process.env) {
  const explicit = (env.ORCA_BUILD_COMMIT || env.GITHUB_SHA || '').trim()
  if (explicit) {
    if (!/^[0-9a-f]{40}$/i.test(explicit)) {
      throw new Error(`ORCA_BUILD_COMMIT / GITHUB_SHA returned "${explicit}", not a full commit hash.`)
    }
    return explicit.toLowerCase()
  }
  let commit = ''
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch (error) {
    throw new Error(
      `Could not read the source commit with \`git rev-parse HEAD\`: ${
        error instanceof Error ? error.message : String(error)
      }. Sunshine builds must run from a git checkout or set ORCA_BUILD_COMMIT to a full 40-character commit SHA.`
    )
  }
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(`\`git rev-parse HEAD\` returned "${commit}", not a full commit hash.`)
  }
  return commit
}
