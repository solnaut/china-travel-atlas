import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  buildToolEnv,
  ensureTauriCacheJunction,
  getArtifactNames,
  loadSigningConfig,
  PROJECT_ROOT,
  readVersionMeta,
  RELEASE_APPS_DIR,
  runFrontendBuild,
  runNpx,
} from './lib/app-release.mjs'

function pickNewestFile(dir, matcher) {
  if (!existsSync(dir)) return null
  const matches = readdirSync(dir)
    .filter(name => matcher(name))
    .map(name => {
      const fullPath = path.join(dir, name)
      return { name, fullPath, mtimeMs: statSync(fullPath).mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
  return matches[0]?.fullPath || null
}

export function buildDesktop({ skipFrontend = false } = {}) {
  const env = buildToolEnv({ VITE_BASE_PATH: '/' })
  const signing = loadSigningConfig()
  if (!signing.tauri.privateKey) {
    throw new Error(`Missing Tauri updater signing key. Check ${signing.configPath} or TAURI_SIGNING_PRIVATE_KEY.`)
  }

  const { version } = readVersionMeta()
  if (!skipFrontend) {
    console.log('[desktop] Building frontend with VITE_BASE_PATH=/ ...')
    runFrontendBuild(env)
  }

  ensureTauriCacheJunction()

  const buildEnv = {
    ...env,
    TAURI_SIGNING_PRIVATE_KEY: signing.tauri.privateKey,
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: signing.tauri.privateKeyPassword,
  }

  console.log(`[desktop] Running Tauri v2 release build for v${version} ...`)
  const tauriArgs = ['tauri', 'build', '--ci']
  if (skipFrontend) {
    tauriArgs.push('--config', '{"build":{"beforeBuildCommand":""}}')
  }
  runNpx(tauriArgs, { env: buildEnv, timeout: 1_200_000 })

  const bundleRoot = path.join(PROJECT_ROOT, 'src-tauri', 'target', 'release', 'bundle')
  const nsisDir = path.join(bundleRoot, 'nsis')
  const msiDir = path.join(bundleRoot, 'msi')

  const nsisExe = pickNewestFile(nsisDir, name => name.endsWith('-setup.exe'))
  const nsisSig = nsisExe ? `${nsisExe}.sig` : pickNewestFile(nsisDir, name => name.endsWith('-setup.exe.sig'))
  const msiFile = pickNewestFile(msiDir, name => name.endsWith('.msi'))

  if (!nsisExe || !existsSync(nsisExe)) throw new Error(`NSIS installer not found in ${nsisDir}`)
  if (!nsisSig || !existsSync(nsisSig)) throw new Error(`NSIS updater signature (.sig) not found in ${nsisDir}`)
  if (!msiFile || !existsSync(msiFile)) throw new Error(`MSI installer not found in ${msiDir}`)

  const signature = readFileSync(nsisSig, 'utf8').trim()
  if (!signature || signature.length < 40) {
    throw new Error('Generated Tauri .sig file is unexpectedly short or empty.')
  }

  mkdirSync(RELEASE_APPS_DIR, { recursive: true })
  const names = getArtifactNames(version)
  const outExe = path.join(RELEASE_APPS_DIR, names.nsisExe)
  const outSig = path.join(RELEASE_APPS_DIR, names.nsisSig)
  const outMsi = path.join(RELEASE_APPS_DIR, names.msi)

  copyFileSync(nsisExe, outExe)
  copyFileSync(nsisSig, outSig)
  copyFileSync(msiFile, outMsi)

  console.log(`[desktop] Output ready:`)
  console.log(`  - ${outExe} (${statSync(outExe).size} bytes)`)
  console.log(`  - ${outSig} (${statSync(outSig).size} bytes)`)
  console.log(`  - ${outMsi} (${statSync(outMsi).size} bytes)`)

  return { version, exePath: outExe, sigPath: outSig, msiPath: outMsi, signature }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('build-desktop.mjs')) {
  const skipFrontend = process.argv.includes('--skip-frontend')
  buildDesktop({ skipFrontend })
}
