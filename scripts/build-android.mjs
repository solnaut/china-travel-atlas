import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  buildToolEnv,
  getArtifactNames,
  loadSigningConfig,
  parseProxyJvmArgs,
  PROJECT_ROOT,
  readVersionMeta,
  RELEASE_APPS_DIR,
  runCmd,
  runFrontendBuild,
  runNpx,
} from './lib/app-release.mjs'

function resolveBuildToolsDir(androidHome) {
  const buildToolsRoot = path.join(androidHome, 'build-tools')
  if (!existsSync(buildToolsRoot)) {
    throw new Error(`Android build-tools directory not found: ${buildToolsRoot}`)
  }
  const versions = readdirSync(buildToolsRoot).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  const chosen = versions.find(ver => existsSync(path.join(buildToolsRoot, ver, 'zipalign.exe')))
  if (!chosen) {
    throw new Error(`No usable Android build-tools (with zipalign.exe) found in ${buildToolsRoot}`)
  }
  return path.join(buildToolsRoot, chosen)
}

export function buildAndroid({ skipFrontend = false, offline = false } = {}) {
  const env = buildToolEnv({ VITE_BASE_PATH: '/' })
  if (!env.ANDROID_HOME || !existsSync(env.ANDROID_HOME)) {
    throw new Error('ANDROID_HOME is not configured or does not exist.')
  }
  const signing = loadSigningConfig()
  if (!signing.android.keystorePath || !existsSync(signing.android.keystorePath)) {
    throw new Error(`Android keystore not found: ${signing.android.keystorePath || '(unset)'}`)
  }
  if (!signing.android.keyAlias || !signing.android.storePassword || !signing.android.keyPassword) {
    throw new Error(`Incomplete Android signing config in ${signing.configPath}`)
  }

  const { version, versionCode } = readVersionMeta()
  if (!skipFrontend) {
    console.log('[android] Building frontend with VITE_BASE_PATH=/ ...')
    runFrontendBuild(env)
  }

  console.log('[android] Syncing Capacitor Android project ...')
  runNpx(['cap', 'sync', 'android'], { env, timeout: 300_000 })

  const androidDir = path.join(PROJECT_ROOT, 'android')
  const gradleArgs = ['--no-daemon', 'assembleRelease']
  if (offline) {
    gradleArgs.push('--offline')
  } else {
    gradleArgs.unshift(...parseProxyJvmArgs(env))
  }

  console.log(`[android] Running Gradle assembleRelease for v${version} (versionCode ${versionCode}) ...`)
  const gradleCmd = process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : './gradlew'
  const gradleCallArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', path.join(androidDir, 'gradlew.bat'), ...gradleArgs]
    : gradleArgs
  runCmd(gradleCmd, gradleCallArgs, { cwd: androidDir, env, timeout: 1_200_000 })

  const buildToolsDir = resolveBuildToolsDir(env.ANDROID_HOME)
  const zipalign = path.join(buildToolsDir, 'zipalign.exe')
  const apksigner = path.join(buildToolsDir, 'apksigner.bat')

  const apkReleaseDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release')
  const unsignedApk = path.join(apkReleaseDir, 'app-release-unsigned.apk')
  const alignedApk = path.join(apkReleaseDir, 'app-release-aligned.apk')
  const names = getArtifactNames(version)
  const signedApk = path.join(apkReleaseDir, names.apk)

  if (!existsSync(unsignedApk)) {
    throw new Error(`Unsigned release APK not found: ${unsignedApk}`)
  }

  console.log('[android] Aligning APK (16KB page alignment) ...')
  runCmd(zipalign, ['-P', '16', '-f', '4', unsignedApk, alignedApk], { cwd: androidDir, env })

  console.log('[android] Signing release APK ...')
  const signEnv = {
    ...env,
    ANDROID_KS_PASS: signing.android.storePassword,
    ANDROID_KEY_PASS: signing.android.keyPassword,
  }
  runCmd(
    process.env.ComSpec || 'cmd.exe',
    [
      '/d', '/s', '/c', apksigner, 'sign',
      '--ks', signing.android.keystorePath,
      '--ks-key-alias', signing.android.keyAlias,
      '--ks-pass', 'env:ANDROID_KS_PASS',
      '--key-pass', 'env:ANDROID_KEY_PASS',
      '--out', signedApk,
      alignedApk,
    ],
    { cwd: androidDir, env: signEnv },
  )

  console.log('[android] Verifying APK signature and alignment ...')
  runCmd(
    process.env.ComSpec || 'cmd.exe',
    ['/d', '/s', '/c', apksigner, 'verify', '--verbose', '--print-certs', signedApk],
    { cwd: androidDir, env },
  )
  runCmd(zipalign, ['-c', '-P', '16', '4', signedApk], { cwd: androidDir, env })

  mkdirSync(RELEASE_APPS_DIR, { recursive: true })
  const outApk = path.join(RELEASE_APPS_DIR, names.apk)
  copyFileSync(signedApk, outApk)

  console.log(`[android] Output ready:`)
  console.log(`  - ${outApk} (${statSync(outApk).size} bytes)`)

  return { version, versionCode, apkPath: outApk }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-android.mjs')) {
  const skipFrontend = process.argv.includes('--skip-frontend')
  const offline = process.argv.includes('--offline')
  buildAndroid({ skipFrontend, offline })
}
