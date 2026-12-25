import { tr } from '../../i18n/language'
import {
  HelperStopOutcome,
  isHelperStopDone
} from '../../../../src/shared/orchestration/workers/orchestration-worker-stop-receipt'
import { record } from '../../shell/records'

export function checkStop(
  value: unknown,
  dispatch: string,
  notify: (message: string, danger?: boolean) => void
) {
  if (
    !record(value) ||
    value.dispatchId !== dispatch ||
    typeof value.state !== 'string' ||
    (value.state !== 'stopped' && value.alreadySettled !== true) ||
    value.processAction === 'unknown'
  ) {
    return false
  }
  const pending: string[] = []
  let reason = typeof value.helperStopError === 'string' ? value.helperStopError : ''
  if (value.helpers != null) {
    if (Array.isArray(value.helpers)) {
      for (const entry of value.helpers) {
        const parsed = HelperStopOutcome.safeParse(entry)
        if (!parsed.success) {
          reason ||= tr('Unknown helper status.')
        } else if (!isHelperStopDone(parsed.data)) {
          pending.push(parsed.data.dispatchId)
          reason ||= parsed.data.lastError || ''
        }
      }
    } else {
      reason ||= tr('Unknown helper status.')
    }
  }
  reason ||= typeof value.helperWarning === 'string' ? value.helperWarning : ''
  if (pending.length || reason) {
    const ids = pending.length ? ` (${pending.join(', ')})` : ''
    notify(
      tr('Worker finished. Helpers may still be running{{ids}}. {{reason}}', {
        ids,
        reason
      }).trim(),
      true
    )
  }
  if (typeof value.warning === 'string' && value.warning) {
    notify(value.warning, true)
  }
  return true
}
