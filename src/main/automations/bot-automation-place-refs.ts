import type { Automation } from '../../shared/automations/automation-definition'

export type ConnectorRefResolver = unknown

export function assertBotPlacesUnchanged(
  _current: Pick<Automation, 'bot' | 'on'> | undefined,
  _unchangedSince: unknown
): void {}

export async function withPatchPlaceRefs<T extends Record<string, unknown>>(
  _placeRefs: unknown,
  _botId: string,
  _patch: T,
  _current?: unknown
): Promise<Partial<T>> {
  return {}
}
