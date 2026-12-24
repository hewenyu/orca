export async function recoverRefusedManagedPairing(
  _userDataPath: string,
  _environmentId: string
): Promise<'built' | 'repaired' | null> {
  return null
}

export async function handleManagedSharedControlRefusal(
  _userDataPath: string,
  _environmentId: string,
  _refusedPairingKey: string | null = null
): Promise<'retry' | 'stop' | null> {
  return null
}
