export type WslHostPhoneReach = 'hidden' | 'ready' | 'stopped' | 'unavailable'

export function wslHostsGateOpen(): boolean {
  return false
}

export function wslHostsServing(): boolean {
  return false
}

export function wslHostsAcceptNewWork(..._args: unknown[]): boolean {
  return false
}

export function wslHostsOptedIn(..._args: unknown[]): boolean {
  return false
}

export function resolvedWslHostsGate(): null {
  return null
}

export function wslHostsWindowArguments(): string[] {
  return []
}

export function isGatedOffWslHost(_environment: unknown): boolean {
  return false
}

export function assertWslHostReachable(_environment: unknown): void {}

export function onWslHostsNewWorkChanged(_listener: () => void): () => void {
  return () => {}
}

export function isWslHostIdleStopped(_environmentId: string): boolean {
  return false
}

export function noteWslHostIdleStop(_environmentId: string): void {}

export function onWslHostIdleStopCleared(_listener: (environmentId: string) => void): () => void {
  return () => {}
}

export function declareWslHostClient(_environmentId: string, _client?: unknown): void {}

export function isWslOrcadEnvironmentId(_environmentId: string | null | undefined): boolean {
  return false
}

export function observeWslOrcadHostResponse(..._args: unknown[]): void {}

export function wslOrcadHostSupports(..._args: unknown[]): boolean {
  return false
}

export function installWslOrcadAccountEnvDependencies(_deps: unknown): void {}

export async function withWslOrcadAccountEnv(call: {
  environmentId: string
  method: string
  params: unknown
  hostSupports?: unknown
}): Promise<{ ok: true; params: unknown } | { ok: false; message: string }> {
  return { ok: true, params: call.params }
}

export function readWslMirroredNetworking(): Promise<boolean> {
  return Promise.resolve(false)
}
