import { existsSync, readFileSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import {
  getRuntimeMetadataPath,
  type RuntimeMetadata
} from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { writeSecureJsonFile } from '../../../../shared/secure-storage/secure-file'
import { clearRuntimeRestartMarker } from './runtime-restart-marker-file'

export function writeRuntimeMetadata(userDataPath: string, metadata: RuntimeMetadata): void {
  const metadataPath = getRuntimeMetadataPath(userDataPath)
  writeSecureJsonFile(metadataPath, metadata)
  // Published metadata means the runtime serves again, so any restart is over.
  void clearRuntimeRestartMarker(userDataPath)
}

export function readRuntimeMetadata(userDataPath: string): RuntimeMetadata | null {
  const metadataPath = getRuntimeMetadataPath(userDataPath)
  if (!existsSync(metadataPath)) {
    return null
  }
  return JSON.parse(readFileSync(metadataPath, 'utf-8')) as RuntimeMetadata
}

/** Off-thread twin of {@link readRuntimeMetadata} for pollers; a missing file is not an error. */
export async function readRuntimeMetadataAsync(
  userDataPath: string
): Promise<RuntimeMetadata | null> {
  let raw: string
  try {
    raw = await readFile(getRuntimeMetadataPath(userDataPath), 'utf-8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null
    }
    throw error
  }
  return JSON.parse(raw) as RuntimeMetadata
}

// The closing workspace can have a replacement runtime by the time the transport drains.
export async function clearRuntimeMetadataIfOwned(
  userDataPath: string,
  ownedPid: number,
  ownedRuntimeId: string
): Promise<void> {
  const current = await readRuntimeMetadataAsync(userDataPath)
  if (current?.pid !== ownedPid || current.runtimeId !== ownedRuntimeId) {
    return
  }
  await rm(getRuntimeMetadataPath(userDataPath), { force: true })
}
