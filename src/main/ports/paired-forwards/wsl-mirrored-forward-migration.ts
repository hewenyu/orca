export function restorePairedPortForwardsWhenVerified(_options: {
  sharesLoopback: (environmentId: string) => Promise<boolean>
  hostKey: (environmentId: string) => Promise<string | null>
}): (snapshot: unknown) => void {
  return () => {}
}
