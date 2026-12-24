import { systemPreferences } from 'electron'
import type { MediaAccessPermissionRequest } from 'electron'
import { PERSONAL_PHASE1_SURFACES } from '../../shared/personal/phase1-surface-policy'

export function isMediaPermissionSurfaceEnabled(): boolean {
  return PERSONAL_PHASE1_SURFACES.voiceDictation || PERSONAL_PHASE1_SURFACES.embeddedBrowser
}

export function requestedMediaTypes(
  details: MediaAccessPermissionRequest | undefined
): Set<'audio' | 'video'> {
  return new Set(details?.mediaTypes ?? [])
}

export function hasSystemMediaAccess(mediaType: string | undefined): boolean {
  if (!isMediaPermissionSurfaceEnabled()) {
    return false
  }
  if (process.platform !== 'darwin') {
    return true
  }
  if (mediaType === 'audio') {
    return systemPreferences.getMediaAccessStatus('microphone') === 'granted'
  }
  if (mediaType === 'video') {
    return systemPreferences.getMediaAccessStatus('camera') === 'granted'
  }
  return false
}

export async function requestSystemMediaAccess(
  details: MediaAccessPermissionRequest | undefined
): Promise<boolean> {
  if (!isMediaPermissionSurfaceEnabled()) {
    return false
  }
  if (process.platform !== 'darwin') {
    return true
  }

  const mediaTypes = requestedMediaTypes(details)
  if (mediaTypes.size === 0) {
    return false
  }

  if (mediaTypes.has('audio')) {
    const granted = await systemPreferences.askForMediaAccess('microphone')
    if (!granted) {
      return false
    }
  }
  if (mediaTypes.has('video')) {
    const granted = await systemPreferences.askForMediaAccess('camera')
    if (!granted) {
      return false
    }
  }
  return true
}
