import { execFileSync } from 'node:child_process'
import { cp, mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { artifact } from './artifact.mjs'
import { mobileBundle } from './mobile-bundle.mjs'

const minimum = '16.0'
const run = (bin, args, cwd) => execFileSync(bin, args, { stdio: 'inherit', cwd })
const data = (bin, args, input) => execFileSync(bin, args, { input, encoding: 'utf8' })

export function iosInfo(app, simulator) {
  const orientations = [
    'UIInterfaceOrientationPortrait',
    'UIInterfaceOrientationLandscapeLeft',
    'UIInterfaceOrientationLandscapeRight'
  ]
  return {
    ...app.ios.infoPlist,
    CFBundleIdentifier: app.id,
    CFBundleName: app.name,
    CFBundleExecutable: app.name,
    CFBundleDisplayName: app.name,
    CFBundleDevelopmentRegion: 'en',
    CFBundleInfoDictionaryVersion: '6.0',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: app.version,
    CFBundleVersion: String(app.build),
    CFBundleSupportedPlatforms: [simulator ? 'iPhoneSimulator' : 'iPhoneOS'],
    CFBundleURLTypes: [
      { CFBundleURLName: app.id, CFBundleTypeRole: 'Editor', CFBundleURLSchemes: app.schemes }
    ],
    MinimumOSVersion: minimum,
    LSRequiresIPhoneOS: true,
    CADisableMinimumFrameDurationOnPhone: true,
    UIDeviceFamily: [1, 2],
    UILaunchScreen: {},
    UIApplicationSceneManifest: { UIApplicationSupportsMultipleScenes: false },
    UISupportedInterfaceOrientations: orientations,
    'UISupportedInterfaceOrientations~ipad': [
      ...orientations,
      'UIInterfaceOrientationPortraitUpsideDown'
    ]
  }
}

function plist(path, content) {
  data('plutil', ['-convert', 'binary1', '-o', path, '-'], JSON.stringify(content))
}

export function entitlements(grant, id) {
  const team = grant?.['com.apple.developer.team-identifier']
  const allowed = grant?.['application-identifier']
  const prefix = typeof allowed === 'string' && allowed.split('.')[0]
  const actual = `${prefix}.${id}`
  if (
    typeof team !== 'string' ||
    !/^[a-zA-Z0-9]+$/.test(team) ||
    !prefix ||
    !/^[a-zA-Z0-9]+$/.test(prefix) ||
    !(allowed === actual || (allowed.endsWith('.*') && actual.startsWith(allowed.slice(0, -1))))
  ) {
    throw new Error('The provisioning profile does not cover this application.')
  }
  return {
    'application-identifier': actual,
    'com.apple.developer.team-identifier': team,
    ...(grant['get-task-allow'] === true ? { 'get-task-allow': true } : {})
  }
}

async function sign(dir, output, app, simulator) {
  const { SUNSHINE_IOS_PROFILE: profile, SUNSHINE_IOS_IDENTITY: identity } = process.env
  if (!simulator && !profile && !identity) {
    return 'unsigned'
  }
  const args = ['--force', '--sign', simulator ? '-' : identity]
  if (!simulator) {
    if (!profile || !identity || identity === '-') {
      throw new Error('Set both SUNSHINE_IOS_IDENTITY and SUNSHINE_IOS_PROFILE')
    }
    const decoded = data('security', ['cms', '-D', '-i', profile])
    const grants = JSON.parse(
      data('plutil', ['-extract', 'Entitlements', 'json', '-o', '-', '-'], decoded)
    )
    const file = join(output, 'Entitlements.plist')
    plist(file, entitlements(grants, app.id))
    await cp(profile, join(dir, 'embedded.mobileprovision'))
    args.push('--entitlements', file, '--generate-entitlement-der')
  }
  run('codesign', [...args, dir])
  run('codesign', ['--verify', '--strict', dir])
  return simulator ? 'simulator' : 'signed'
}

export async function packageIos(options) {
  const { app, output, brand, target } = options
  const simulator = target === 'ios-simulator'
  const sdk = simulator ? 'iphonesimulator' : 'iphoneos'
  const arch = `arm64-apple-ios${minimum}${simulator ? '-simulator' : ''}`
  const component = await artifact(
    'https://github.com/longbridge/nsh/releases/download/v0.6.1/nsh-embed-ios.zip',
    '35df68e58cb05de5e802d4fb9bd92b9bace0b3cf5dc480b3a68c6ab5f103c478'
  )
  const slice = `nsh-embed-ios/NativeShell.xcframework/ios-arm64${simulator ? '-simulator' : ''}`
  run('unzip', ['-q', component, `${slice}/*`], output)
  const payload = join(output, 'Payload')
  const bundle = `${app.name}.app`
  const dir = join(payload, bundle)
  await mkdir(dir, { recursive: true })
  const assets = await mobileBundle(options)
  for (const name of ['nsh', 'licenses']) {
    await rename(join(assets, name), join(dir, name))
  }
  const sdkroot = data('xcrun', ['--sdk', sdk, '--show-sdk-path']).trim()
  run('xcrun', [
    '--sdk',
    sdk,
    'swiftc',
    '-O',
    '-parse-as-library',
    '-swift-version',
    '6',
    '-strict-concurrency=complete',
    '-module-name',
    'Sunshine',
    '-target',
    arch,
    '-sdk',
    sdkroot,
    '-F',
    join(output, slice),
    '-framework',
    'NativeShell',
    join(import.meta.dirname, '../native/ios/Sunshine.swift'),
    '-o',
    join(dir, app.name)
  ])
  const catalog = join(output, 'Assets.xcassets')
  await cp(join(brand, 'ios'), catalog, { recursive: true })
  await writeFile(
    join(catalog, 'Contents.json'),
    JSON.stringify({ info: { version: 1, author: 'xcode' } })
  )
  const partial = join(output, 'icons.plist')
  run('xcrun', [
    '--sdk',
    sdk,
    'actool',
    catalog,
    '--compile',
    dir,
    '--platform',
    sdk,
    '--minimum-deployment-target',
    minimum,
    '--app-icon',
    'AppIcon',
    '--target-device',
    'iphone',
    '--target-device',
    'ipad',
    '--output-partial-info-plist',
    partial
  ])
  const icons = JSON.parse(data('plutil', ['-convert', 'json', '-o', '-', partial]))
  if (!icons.CFBundleIcons) {
    throw new Error('Missing compiled iOS app icon')
  }
  const info = join(dir, 'Info.plist')
  plist(info, { ...iosInfo(app, simulator), ...icons })
  run('plutil', ['-lint', info])
  const kind = await sign(dir, output, app, simulator)
  const device = kind === 'signed'
  const file = `${app.name}-${app.version}-ios-${kind}.${device ? 'ipa' : 'zip'}`
  run('ditto', ['-c', '-k', '--norsrc', '--keepParent', device ? payload : dir, join(output, file)])
  return file
}
