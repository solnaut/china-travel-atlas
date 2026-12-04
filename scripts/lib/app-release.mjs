import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
export const REPO_SLUG = 'solnaut/china-travel-atlas'
export const APP_SLUG = 'china-travel-atlas'
export const APP_DISPLAY_NAME = '山河寻味'
export const RELEASE_APPS_DIR = path.join(PROJECT_ROOT, 'release', 'apps')
export const DEFAULT_KEYSTORE_DIR = process.env.CHINA_TRAVEL_ATLAS_SIGNING_DIR
  || 'D:\\software\\DevTools\\keystores\\china-travel-atlas'
export const TAURI_CACHE_DIR = process.env.TAURI_CACHE_DIR || 'D:\\software\\DevTools\\tauri-cache'

export const MIRROR_PREFIXES = {
  ghproxy: 'https://gh-proxy.com/',
  isteed: 'https://cors.isteed.cc/',
}

export function buildToolEnv(extraEnv = {}) {
  const defaults = {
    JAVA_HOME: 'D:\\software\\DevTools\\jdk-21',
    ANDROID_HOME: 'D:\\software\\DevTools\\android-sdk',
    ANDROID_SDK_ROOT: 'D:\\software\\DevTools\\android-sdk',
    GRADLE_USER_HOME: 'D:\\software\\DevTools\\gradle-home',
    RUSTUP_HOME: 'D:\\software\\DevTools\\rustup',
    CARGO_HOME: 'D:\\software\\DevTools\\cargo',
    npm_config_cache: 'D:\\software\\DevTools\\npm-cache',
    ANDROID_USER_HOME: 'D:\\software\\DevTools\\android-user-home',
  }

  const env = { ...process.env }
  for (const [key, fallbackPath] of Object.entries(defaults)) {
    if (!env[key] && existsSync(fallbackPath)) {
      env[key] = fallbackPath
    }
  }

  const extraPathDirs = [
    env.JAVA_HOME && path.join(env.JAVA_HOME, 'bin'),
    env.CARGO_HOME && path.join(env.CARGO_HOME, 'bin'),
    env.ANDROID_HOME && path.join(env.ANDROID_HOME, 'platform-tools'),
    env.ANDROID_HOME && path.join(env.ANDROID_HOME, 'cmdline-tools', 'latest', 'bin'),
  ].filter(dir => dir && existsSync(dir))

  const currentPath = env.PATH || env.Path || ''
  const mergedPath = [...extraPathDirs, currentPath].filter(Boolean).join(path.delimiter)
  env.PATH = mergedPath
  if ('Path' in env) env.Path = mergedPath

  return { ...env, ...extraEnv }
}

export function loadSigningConfig() {
  const localConfigPath = path.join(DEFAULT_KEYSTORE_DIR, 'signing.local.json')
  let fileConfig = {}
  if (existsSync(localConfigPath)) {
    const raw = readFileSync(localConfigPath, 'utf8').replace(/^\uFEFF/, '')
    fileConfig = JSON.parse(raw)
  }

  const androidCfg = fileConfig.android || {}
  const tauriCfg = fileConfig.tauri || {}

  const tauriPrivateKeyPath = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH || tauriCfg.privateKeyPath || ''
  const tauriPrivateKey = process.env.TAURI_SIGNING_PRIVATE_KEY
    || (tauriPrivateKeyPath && existsSync(tauriPrivateKeyPath) ? readFileSync(tauriPrivateKeyPath, 'utf8').trim() : '')

  return {
    configPath: localConfigPath,
    android: {
      keystorePath: process.env.ANDROID_KEYSTORE_PATH || androidCfg.keystorePath || '',
      keyAlias: process.env.ANDROID_KEY_ALIAS || androidCfg.keyAlias || '',
      storePassword: process.env.ANDROID_STORE_PASSWORD || androidCfg.storePassword || '',
      keyPassword: process.env.ANDROID_KEY_PASSWORD || androidCfg.keyPassword || '',
    },
    tauri: {
      privateKeyPath: tauriPrivateKeyPath,
      publicKeyPath: tauriCfg.publicKeyPath || '',
      privateKey: tauriPrivateKey,
      privateKeyPassword: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? tauriCfg.privateKeyPassword ?? '',
    },
  }
}

export function ensureTauriCacheJunction() {
  if (!existsSync(TAURI_CACHE_DIR)) return
  const targetDir = path.join(PROJECT_ROOT, 'src-tauri', 'target')
  const localTools = path.join(targetDir, '.tauri')
  mkdirSync(targetDir, { recursive: true })
  if (!existsSync(localTools)) {
    symlinkSync(TAURI_CACHE_DIR, localTools, 'junction')
  }
}

export function readVersionMeta() {
  const pkg = JSON.parse(readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'))
  const gradle = readFileSync(path.join(PROJECT_ROOT, 'android', 'app', 'build.gradle'), 'utf8')
  const codeMatch = gradle.match(/\bversionCode\s+(\d+)/)
  return {
    version: pkg.version,
    versionCode: codeMatch ? Number(codeMatch[1]) : 1,
  }
}

export function syncVersions(nextVersion, nextVersionCode) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
    throw new Error(`Invalid semver version: ${nextVersion}`)
  }
  if (!Number.isInteger(nextVersionCode) || nextVersionCode < 1) {
    throw new Error(`Invalid Android versionCode: ${nextVersionCode}`)
  }

  const pkgPath = path.join(PROJECT_ROOT, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.version = nextVersion
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')

  const tauriConfPath = path.join(PROJECT_ROOT, 'src-tauri', 'tauri.conf.json')
  const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf8'))
  tauriConf.version = nextVersion
  writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8')

  const cargoPath = path.join(PROJECT_ROOT, 'src-tauri', 'Cargo.toml')
  const cargo = readFileSync(cargoPath, 'utf8')
  const updatedCargo = cargo.replace(/^(\[package\][\s\S]*?^version\s*=\s*")[^"]+(")/m, `$1${nextVersion}$2`)
  if (updatedCargo === cargo && !cargo.includes(`version = "${nextVersion}"`)) {
    throw new Error('Failed to update version in src-tauri/Cargo.toml')
  }
  writeFileSync(cargoPath, updatedCargo, 'utf8')

  const gradlePath = path.join(PROJECT_ROOT, 'android', 'app', 'build.gradle')
  let gradle = readFileSync(gradlePath, 'utf8')
  gradle = gradle
    .replace(/(\bversionCode\s+)\d+/, `$1${nextVersionCode}`)
    .replace(/(\bversionName\s+")[^"]+(")/, `$1${nextVersion}$2`)
  writeFileSync(gradlePath, gradle, 'utf8')
}

export function runCmd(command, args, options = {}) {
  const { cwd = PROJECT_ROOT, env = buildToolEnv(), stdio = 'inherit', timeout = 900_000, shell = false } = options
  const result = spawnSync(command, args, {
    cwd,
    env,
    stdio,
    timeout,
    shell,
    windowsHide: true,
    encoding: stdio === 'pipe' ? 'utf8' : undefined,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const details = stdio === 'pipe' && result.stderr ? `\n${result.stderr}` : ''
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}${details}`)
  }
  return result
}

export function runFrontendBuild(env = buildToolEnv()) {
  runCmd(
    process.execPath,
    [path.join(PROJECT_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'],
    { env: { ...env, VITE_BASE_PATH: '/' } },
  )
}

export function runNpx(args, options = {}) {
  const cmd = process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npx'
  const fullArgs = process.platform === 'win32' ? ['/d', '/s', '/c', 'npx.cmd', '--no-install', ...args] : ['--no-install', ...args]
  return runCmd(cmd, fullArgs, options)
}

export function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

export function parseProxyJvmArgs(env) {
  const args = []
  const addProxy = (rawUrl, scheme) => {
    if (!rawUrl) return
    try {
      const parsed = new URL(rawUrl)
      if (parsed.hostname && parsed.port) {
        args.push(`-D${scheme}.proxyHost=${parsed.hostname}`, `-D${scheme}.proxyPort=${parsed.port}`)
      }
    } catch {
      // Ignore malformed proxy env var.
    }
  }
  addProxy(env.HTTP_PROXY || env.http_proxy, 'http')
  addProxy(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy, 'https')
  return args
}

export function getArtifactNames(version) {
  return {
    nsisExe: `${APP_SLUG}_${version}_x64-setup.exe`,
    nsisSig: `${APP_SLUG}_${version}_x64-setup.exe.sig`,
    msi: `${APP_SLUG}_${version}_x64.msi`,
    apk: `${APP_SLUG}_${version}_android.apk`,
  }
}
