import type { NetworkProxySettings } from '../../shared/network/network-proxy'

let resolveNetworkProxySettings: (() => NetworkProxySettings) | null = null

export function setNetworkProxySettingsSource(resolver: (() => NetworkProxySettings) | null): void {
  resolveNetworkProxySettings = resolver
}

export function readNetworkProxySettings(): NetworkProxySettings | null {
  return resolveNetworkProxySettings?.() ?? null
}
