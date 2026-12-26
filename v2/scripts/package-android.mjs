import { execFileSync } from 'node:child_process'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { artifact } from './artifact.mjs'
import { mobileBundle } from './mobile-bundle.mjs'

const host = join(import.meta.dirname, '../native/android')
const abis = ['arm64-v8a', 'x86_64']
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
const run = (bin, args, cwd) => execFileSync(bin, args, { cwd, stdio: 'inherit' })

// Validate this exact DEX input with the desktop QR encoder before packaging.
async function testScanner(output, zxing) {
  const { default: QRCode } = await import('qrcode')
  const input = `sunshine://pair?code=${'Sunshine_0123456789-test'.repeat(21)}`
  const { modules } = QRCode.create(input, { errorCorrectionLevel: 'M' })
  const header = Buffer.alloc(4)
  header.writeUInt32BE(modules.size)
  const classpath = ['classes', zxing].join(delimiter)
  run(
    'javac',
    [
      '--release',
      '11',
      '-classpath',
      classpath,
      '-d',
      'checks',
      join(import.meta.dirname, '../tests/android/PairingFrameTest.java')
    ],
    output
  )
  execFileSync(
    'java',
    [
      '-classpath',
      ['checks', classpath].join(delimiter),
      'sunshine.mobile.PairingFrameTest',
      input
    ],
    {
      cwd: output,
      input: Buffer.concat([header, modules.data]),
      stdio: ['pipe', 'inherit', 'inherit']
    }
  )
}

async function signing() {
  const {
    SUNSHINE_ANDROID_KEYSTORE: store,
    SUNSHINE_ANDROID_ALIAS: alias,
    SUNSHINE_ANDROID_STORE_PASSWORD: password,
    SUNSHINE_ANDROID_KEY_PASSWORD: key
  } = process.env
  if (store || alias || password || key) {
    if (!store || !alias || !password || !key) {
      throw new Error('Incomplete Android signing configuration')
    }
    return {
      type: 'release',
      args: [
        '--ks',
        resolve(store),
        '--ks-key-alias',
        alias,
        '--ks-pass',
        'env:SUNSHINE_ANDROID_STORE_PASSWORD',
        '--key-pass',
        'env:SUNSHINE_ANDROID_KEY_PASSWORD'
      ]
    }
  }
  const file = join(
    process.env.ANDROID_USER_HOME || join(homedir(), '.android'),
    'sunshine-dev.p12'
  )
  if (!existsSync(file)) {
    await mkdir(dirname(file), { recursive: true })
    run('keytool', [
      '-genkeypair',
      '-keystore',
      file,
      '-storetype',
      'PKCS12',
      '-alias',
      'development',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-dname',
      'CN=Sunshine Development',
      '-storepass',
      'android',
      '-keypass',
      'android'
    ])
  }
  return {
    type: 'development',
    args: ['--ks', file, '--ks-key-alias', 'development', '--ks-pass', 'pass:android']
  }
}

export async function packageAndroid(options) {
  if (!sdk || process.platform === 'win32') {
    throw new Error('Install the Android SDK on Linux or macOS and set ANDROID_HOME')
  }
  const { app, output, brand } = options
  const platform = join(sdk, `platforms/android-${app.android.targetSdk}/android.jar`)
  const tool = (name) => join(sdk, 'build-tools/35.0.1', name)
  const assets = await mobileBundle(options)
  const embed = await artifact(
    'https://github.com/longbridge/nsh/releases/download/v0.6.1/nsh-embed-android.zip',
    '6da8dfd064e94c033935aed35b643e55581fadeb546000b2a5af18f6ec85701e'
  )
  const zxing = await artifact(
    'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar',
    '8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82'
  )
  const payload = join(output, 'payload')
  await mkdir(payload)
  // aapt drops hidden directories, including NSH's .nsh/languages catalog.
  await rename(assets, join(payload, 'assets'))
  run('unzip', ['-qj', embed, 'nsh-embed-android/nsh.aar'], output)
  run(
    'unzip',
    ['-q', 'nsh.aar', 'classes.jar', ...abis.map((abi) => `jni/${abi}/libnsh.so`)],
    output
  )
  await rename(join(output, 'jni'), join(payload, 'lib'))

  const manifest = await readFile(join(host, 'AndroidManifest.xml'), 'utf8')
  await writeFile(
    join(output, 'AndroidManifest.xml'),
    manifest.replace('@ID@', app.id).replace('@NAME@', app.name).replace('@SCHEME@', app.schemes[0])
  )
  run(tool('aapt2'), ['compile', '--dir', join(brand, 'android/res'), '-o', 'compiled.zip'], output)
  run(
    tool('aapt2'),
    [
      'link',
      '-o',
      'unsigned.apk',
      '-I',
      platform,
      '--manifest',
      'AndroidManifest.xml',
      '--min-sdk-version',
      '26',
      '--target-sdk-version',
      String(app.android.targetSdk),
      '--version-code',
      String(app.build),
      '--version-name',
      app.version,
      'compiled.zip'
    ],
    output
  )
  const sources = (await readdir(host))
    .filter((name) => name.endsWith('.java'))
    .map((name) => join(host, name))
  const jars = ['classes.jar', zxing]
  run(
    'javac',
    [
      '--release',
      '11',
      '-encoding',
      'UTF-8',
      '-classpath',
      [platform, ...jars].join(delimiter),
      '-d',
      'classes',
      ...sources
    ],
    output
  )
  await testScanner(output, zxing)
  run('jar', ['--create', '--file', 'host.jar', '-C', 'classes', '.'], output)
  run(
    tool('d8'),
    ['--release', '--min-api', '26', '--lib', platform, '--output', payload, ...jars, 'host.jar'],
    output
  )
  run('zip', ['-q', '-r', '../unsigned.apk', 'assets'], payload)
  run('zip', ['-0', '-q', '-r', '../unsigned.apk', 'classes.dex', 'lib'], payload)
  run(tool('zipalign'), ['-P', '16', '-f', '4', 'unsigned.apk', 'aligned.apk'], output)
  const { type, args } = await signing()
  const file = `${app.name}-${app.version}-android-${type}.apk`
  run(tool('apksigner'), ['sign', ...args, '--out', file, 'aligned.apk'], output)
  run(tool('apksigner'), ['verify', '--verbose', file], output)
  run(tool('zipalign'), ['-c', '-P', '16', '4', file], output)
  const entries = new Set(
    execFileSync('unzip', ['-Z1', file], { cwd: output, encoding: 'utf8' }).trim().split('\n')
  )
  for (const path of await readdir(join(payload, 'assets'), {
    recursive: true,
    withFileTypes: true
  })) {
    if (path.isFile()) {
      const entry = join(path.parentPath, path.name).slice(payload.length + 1)
      if (!entries.has(entry)) {
        throw new Error(`Missing ${entry} in APK`)
      }
    }
  }
  return file
}
