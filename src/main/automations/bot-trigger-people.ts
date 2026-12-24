export type TriggerPeopleSearch = unknown

export const NO_CLOUD_TRIGGERS = {
  own: false,
  github2: false,
  workflows: false,
  ciFinished: false,
  except: false,
  project: false
} as const

export function assertCloudTakesTriggers(
  _capabilities: unknown,
  _on: unknown,
  _currentOn?: unknown
): void {}

export async function withTriggerPeople<T>(
  _people: unknown,
  rules: T,
  _currentOn?: unknown
): Promise<T> {
  return rules
}
