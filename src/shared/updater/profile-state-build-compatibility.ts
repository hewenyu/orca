import { hasReachedAppVersion } from '../app-lifecycle/identity/app-version'

// Orca Personal begins at v0.1.0 (cut from upstream SQLite-native v1.4.214), so every fork release uses SQLite profile storage.
export const SQLITE_PROFILE_RELEASE_FLOOR = '0.1.0'

// Shown verbatim in every locale; the renderer supplies it rather than trusting status params.
export const PROFILE_STATE_LATEST_JSON_ROLLBACK_COMMAND =
  'orca profile state rollback --latest-json --profile-id <id>'

export function predatesSqliteProfileStorage(
  currentVersion: string,
  targetVersion: string
): boolean {
  return (
    hasReachedAppVersion(currentVersion, SQLITE_PROFILE_RELEASE_FLOOR) &&
    !hasReachedAppVersion(targetVersion, SQLITE_PROFILE_RELEASE_FLOOR)
  )
}
