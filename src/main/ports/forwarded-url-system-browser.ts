import type { ForwardedUrlOpenRequest } from '../../shared/workspace/ports/forwarded-url-open'

export async function systemBrowserUrlForForward(
  _request: ForwardedUrlOpenRequest
): Promise<{ url: URL; movedToIpv4: boolean } | null> {
  return null
}
