export const WSL_HOLDER_UNINSTALL_FLAG = '--orca-uninstall-release-wsl-holders'
export const WSL_SERVER_UNINSTALL_FLAG = '--orca-uninstall-stop-wsl-servers'

export function runWslHolderUninstallPreflight(_argv: readonly string[] = process.argv): boolean {
  return false
}
