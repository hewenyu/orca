export function hasGitConflictMarkers(text: string): boolean {
  return /^(?:<{7}|[|]{7}|>{7}|={7,}[ \t]*\r?$)/m.test(text)
}
