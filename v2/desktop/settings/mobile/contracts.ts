import { z } from 'zod'

export const network = z.object({ mobileAddress: z.string().nullable().optional() })
export const addresses = network.extend({
  interfaces: z.array(
    z.object({
      name: z.string(),
      address: z.string(),
      tailscale: z.boolean().optional(),
      hasDefaultRoute: z.boolean().optional()
    })
  )
})
export const devices = network.extend({
  devices: z.array(
    z.object({
      name: z.string(),
      deviceId: z.string(),
      scope: z.string(),
      lastSeenAt: z.number().nullable(),
      pairedAt: z.number(),
      keyFingerprint: z.string().optional(),
      usesLegacyEncryption: z.boolean().optional(),
      olderPairingMethod: z.boolean().optional()
    })
  )
})
export const issued = z.object({
  available: z.literal(true),
  scope: z.literal('mobile'),
  connectionMode: z.literal('local-only'),
  pairingUrl: z.string().min(1),
  endpoint: z.string().min(1),
  deviceId: z.string().min(1)
})
export type Device = z.infer<typeof devices>['devices'][number]
export type Adapter = z.infer<typeof addresses>['interfaces'][number]
