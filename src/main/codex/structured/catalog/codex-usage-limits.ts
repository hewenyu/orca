import { usageLimitResetsAt } from '../../../../shared/agent-session/failures/agent-session-usage-limit'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_MS = 24 * 60 * 60 * 1000
/** Codex's error text: "try again at 3:05 PM." today, else "try again at Jan 2nd, 2027 3:05 PM.",
 *  in its own local time and to the minute. */
const TRY_AGAIN_AT =
  /\btry again at (?:([a-z]{3}) (\d{1,2})(?:st|nd|rd|th), (\d{4}) )?(\d{1,2}):(\d{2}) ([ap]m)\./i

/** The reset Codex's error text names; undefined unless it reads exactly as a time still to come. */
export function codexUsageLimitResetFromText(
  text: string,
  now: number,
  failureAt = now
): number | undefined {
  const match = TRY_AGAIN_AT.exec(text)
  if (!match) {
    return undefined
  }
  const [, monthName, dayText, yearText, hourText, minuteText, meridiem] = match
  const hour = Number(hourText)
  const minute = Number(minuteText)
  if (hour < 1 || hour > 12 || minute > 59) {
    return undefined
  }
  const failureDate = new Date(failureAt)
  const month = monthName ? MONTHS.indexOf(monthName.toLowerCase()) : failureDate.getMonth()
  const day = dayText ? Number(dayText) : failureDate.getDate()
  const year = yearText ? Number(yearText) : failureDate.getFullYear()
  if (month < 0) {
    return undefined
  }
  const localHour = (hour % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0)
  const wall = Date.UTC(year, month, day, localHour, minute)
  const offsets = new Set([
    new Date(wall - DAY_MS).getTimezoneOffset(),
    new Date(wall + DAY_MS).getTimezoneOffset()
  ])
  let reset = Infinity
  for (const offset of offsets) {
    const at = new Date(wall + offset * 60_000)
    if (
      at.getFullYear() !== year ||
      at.getMonth() !== month ||
      at.getDate() !== day ||
      at.getHours() !== localHour ||
      at.getMinutes() !== minute
    ) {
      continue
    }
    // The text drops seconds. Resolve the minute at failure time so replay cannot choose a later fold.
    const minuteEnd = at.getTime() + 60_000
    if (minuteEnd > failureAt) {
      reset = Math.min(reset, minuteEnd)
    }
  }
  return reset > now ? usageLimitResetsAt(reset, now) : undefined
}
