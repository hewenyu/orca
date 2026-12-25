import { classifyRemotePairingHostname } from '../../../src/shared/remote-runtime/pairing/remote-pairing-address'

export function destination(raw: string) {
  const error = new Error('Use a direct LAN or Tailscale pairing code.')
  if (
    !/^wss?:\/\/[^\s@/?#\\]+\/?$/i.test(raw) ||
    Array.from(raw).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  ) {
    throw error
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw error
  }
  const kind = classifyRemotePairingHostname(url.hostname)
  if (
    !['lan', 'vpn', 'tailscale'].includes(kind) &&
    !url.hostname.endsWith('.ts.net') &&
    !url.hostname.endsWith('.local')
  ) {
    throw error
  }
  return url.host
}
