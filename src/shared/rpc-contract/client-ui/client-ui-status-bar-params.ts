import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isStatusBarItem } from '../../status-bar/status-bar-defaults'

const OptionalBoolean = lazyZodSchema(() => z.boolean().optional())

export const ClientUiStatusBarFields = {
  // Drop unknown future item ids element-by-element so newer viewers' toggles on known items still persist,
  // while leaving an all-unknown non-empty list omitted instead of wiping the host's status bar.
  statusBarItems: lazyZodSchema(() =>
    z
      .array(z.string())
      .transform((items) => {
        const known = items.filter(isStatusBarItem)
        return items.length === 0 || known.length > 0 ? known : undefined
      })
      .optional()
  ),
  _portsStatusBarDefaultAdded: OptionalBoolean,
  _gitBlameStatusBarDefaultAdded: OptionalBoolean,
  statusBarVisible: OptionalBoolean
}
