import type { IncomingMessage } from 'node:http'
import {
  classifyNetworkSource,
  normalizeSourceAddress,
  type NetworkSourceClass
} from './source-admission/network-source-class'
export type DirectSocketSource = {
  transport: 'direct'
  sourceClass?: NetworkSourceClass
  offComputer?: boolean
  hasUpgradeOrigin?: boolean
  mobileOnly?: true
}
export function directSocketSource(request: IncomingMessage): DirectSocketSource {
  const { localAddress, remoteAddress } = request.socket
  const sourceClass = classifyNetworkSource(remoteAddress)
  return {
    transport: 'direct',
    sourceClass: sourceClass ?? undefined,
    // A local browser can also open its own serve URL via the computer's LAN address.
    offComputer:
      sourceClass !== null &&
      sourceClass !== 'loopback' &&
      normalizeSourceAddress(remoteAddress) !== normalizeSourceAddress(localAddress),
    hasUpgradeOrigin: request.headers.origin !== undefined
  }
}
