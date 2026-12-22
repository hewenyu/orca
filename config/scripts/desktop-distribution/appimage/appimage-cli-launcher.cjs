const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { generateAppRunScript } = require('app-builder-lib/out/targets/appimage/appImageUtil')

// The shared Linux app tree also feeds deb/rpm, where AppRun would imply an extracted AppImage.
const appImageCliLauncherFpmArgs = ['--exclude', '*/AppRun']

/** Generates the AppImage AppRun launcher that routes local CLI commands to the packaged binary before Chromium starts. */
function writeAppImageCliLauncher(context) {
  const { appInfo, executableName } = context.packager
  if (context.packager.config.appImage?.license) {
    throw new Error('The AppImage CLI launcher needs license handling before enabling an EULA')
  }
  const desktop = generateAppRunScript({
    ExecutableName: executableName,
    ProductName: appInfo.productName,
    ProductFilename: appInfo.productFilename,
    DesktopFileName: `${executableName}.desktop`,
    ResourceName: `appimagekit-${executableName}`
  })
  const marker = `BIN="$APPDIR/${executableName}"\n`
  if (desktop.split(marker).length !== 2) {
    throw new Error('The electron-builder AppRun template changed; cannot install CLI routing')
  }
  const routing = `
# Run local commands in the packaged CLI before Chromium starts.
case "\${1-}" in
  --help|--version|-v|status|skills)
    ORCA_CLI_HANDOFF="\${ORCA_CLI_COMMAND:-}" exec "$APPDIR/resources/bin/yueban-ide" "$@" ;;
esac
`
  // The static AppImage builder copies appOutDir over its generated stage launcher.
  writeFileSync(join(context.appOutDir, 'AppRun'), desktop.replace(marker, marker + routing), {
    mode: 0o755
  })
}

module.exports = { appImageCliLauncherFpmArgs, writeAppImageCliLauncher }
