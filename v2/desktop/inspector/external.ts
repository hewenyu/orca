import { tr } from '../i18n/language'
import { openUrl } from 'nsh'

export function webAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\\\p{Cc}]/u.test(value)) {
    return false
  }
  return /^https?:\/\/(?:[a-z0-9_.-]+|\[[\da-f:]+\])(?::\d{1,5})?(?:[/?#]|$)/i.test(value)
}

export async function openPage(url: string) {
  if (!webAddress(url) || !(await openUrl(url)).opened) {
    throw new Error(tr('Could not open this web address in your browser.'))
  }
}
