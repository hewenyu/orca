// Only the local Electron host provides this bridge. Paired web and mobile have separate preloads.
export function isLocalDirectorDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.api?.director)
}
