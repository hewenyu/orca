import { isDeepStrictEqual } from 'node:util'
import { getActiveTeamProfileScope } from '../../orca-profiles/cloud-auth/active-team-capabilities'

type TeamProfile = NonNullable<ReturnType<typeof getActiveTeamProfileScope>>

let report: { profile: TeamProfile; pluginKeys: readonly string[] } | undefined
let notified: { profile: TeamProfile; pluginKeys: Set<string> } | undefined

export function recordRequiredPluginFailures(
  profile: TeamProfile | undefined,
  pluginKeys: readonly string[] | undefined
): boolean {
  const next =
    profile && pluginKeys && isDeepStrictEqual(profile, getActiveTeamProfileScope())
      ? { profile, pluginKeys }
      : undefined
  if (isDeepStrictEqual(report, next)) {
    return false
  }
  report = next
  if (!profile || !isDeepStrictEqual(notified?.profile, profile)) {
    notified = undefined
  } else if (notified && next) {
    const failures = new Set(next.pluginKeys)
    notified.pluginKeys = new Set([...notified.pluginKeys].filter((key) => failures.has(key)))
  }
  return true
}

function activeReport(): typeof report {
  return report && isDeepStrictEqual(report.profile, getActiveTeamProfileScope())
    ? report
    : undefined
}

export function takeRequiredPluginFailures(): { pluginKeys: readonly string[]; notify: boolean } {
  const active = activeReport()
  if (!active) {
    return { pluginKeys: [], notify: false }
  }
  const { profile, pluginKeys } = active
  if (!notified || !isDeepStrictEqual(notified.profile, profile)) {
    notified = { profile, pluginKeys: new Set() }
  }
  const previous = notified.pluginKeys
  const notify = pluginKeys.some((key) => !previous.has(key))
  notified.pluginKeys = new Set(pluginKeys)
  return { pluginKeys, notify }
}
