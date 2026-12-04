import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildAndroid } from './build-android.mjs'
import { buildDesktop } from './build-desktop.mjs'
import {
  APP_DISPLAY_NAME,
  buildToolEnv,
  getArtifactNames,
  MIRROR_PREFIXES,
  readVersionMeta,
  RELEASE_APPS_DIR,
  REPO_SLUG,
  runCmd,
  runFrontendBuild,
  sha256File,
  syncVersions,
} from './lib/app-release.mjs'

function parseArgs(argv) {
  const opts = {
    version: undefined,
    versionCode: undefined,
    notes: undefined,
    skipBuild: false,
    skipUpload: false,
    offlineAndroid: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--version' && argv[i + 1]) {
      opts.version = argv[++i].replace(/^v/i, '')
    } else if (arg === '--version-code' && argv[i + 1]) {
      opts.versionCode = Number.parseInt(argv[++i], 10)
    } else if (arg === '--notes' && argv[i + 1]) {
      opts.notes = argv[++i]
    } else if (arg === '--skip-build') {
      opts.skipBuild = true
    } else if (arg === '--skip-upload') {
      opts.skipUpload = true
    } else if (arg === '--offline-android') {
      opts.offlineAndroid = true
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return opts
}

function buildUpdateManifests({ version, versionCode, notes, pubDate, signature, apkSha256 }) {
  const tag = `v${version}`
  const names = getArtifactNames(version)
  const baseDownload = `https://github.com/${REPO_SLUG}/releases/download/${tag}`
  const releasePageUrl = `https://github.com/${REPO_SLUG}/releases/tag/${tag}`
  const exeUrl = `${baseDownload}/${names.nsisExe}`
  const apkUrl = `${baseDownload}/${names.apk}`

  const makeTauriJson = (prefix = '') => ({
    version,
    notes,
    pub_date: pubDate,
    platforms: {
      'windows-x86_64': {
        signature,
        url: `${prefix}${exeUrl}`,
      },
    },
  })

  const androidJson = {
    version,
    versionCode,
    pubDate,
    notes,
    sha256: apkSha256,
    url: apkUrl,
    mirrorUrls: [
      `${MIRROR_PREFIXES.ghproxy}${apkUrl}`,
      `${MIRROR_PREFIXES.isteed}${apkUrl}`,
    ],
    releasePageUrl,
  }

  return {
    'latest.json': makeTauriJson(''),
    'latest-ghproxy.json': makeTauriJson(MIRROR_PREFIXES.ghproxy),
    'latest-isteed.json': makeTauriJson(MIRROR_PREFIXES.isteed),
    'android-latest.json': androidJson,
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  const current = readVersionMeta()
  let targetVersion = current.version
  let targetVersionCode = current.versionCode

  if (opts.version && opts.version !== current.version) {
    targetVersion = opts.version
    targetVersionCode = Number.isInteger(opts.versionCode) ? opts.versionCode : current.versionCode + 1
    console.log(`[release] Syncing version ${current.version} (code ${current.versionCode}) -> ${targetVersion} (code ${targetVersionCode})`)
    syncVersions(targetVersion, targetVersionCode)
  } else if (Number.isInteger(opts.versionCode) && opts.versionCode !== current.versionCode) {
    targetVersionCode = opts.versionCode
    syncVersions(targetVersion, targetVersionCode)
  }

  const notes = opts.notes?.trim()
    || `${APP_DISPLAY_NAME} v${targetVersion}：内置全部全国地图数据与 200+ 本地实景照片，支持 Windows 桌面端自动更新与 Android 手机端应用内更新检查。`

  const env = buildToolEnv({ VITE_BASE_PATH: '/' })
  if (!opts.skipBuild) {
    console.log('[release] Building shared frontend bundle (VITE_BASE_PATH=/) ...')
    runFrontendBuild(env)
    buildDesktop({ skipFrontend: true })
    buildAndroid({ skipFrontend: true, offline: opts.offlineAndroid })
  }

  const names = getArtifactNames(targetVersion)
  const exePath = path.join(RELEASE_APPS_DIR, names.nsisExe)
  const sigPath = path.join(RELEASE_APPS_DIR, names.nsisSig)
  const msiPath = path.join(RELEASE_APPS_DIR, names.msi)
  const apkPath = path.join(RELEASE_APPS_DIR, names.apk)

  for (const file of [exePath, sigPath, msiPath, apkPath]) {
    if (!existsSync(file)) {
      throw new Error(`Expected release artifact missing: ${file}`)
    }
  }

  const signature = readFileSync(sigPath, 'utf8').trim()
  const apkSha256 = sha256File(apkPath)
  const pubDate = new Date().toISOString()

  const manifests = buildUpdateManifests({
    version: targetVersion,
    versionCode: targetVersionCode,
    notes,
    pubDate,
    signature,
    apkSha256,
  })

  mkdirSync(RELEASE_APPS_DIR, { recursive: true })
  const manifestPaths = []
  for (const [fileName, payload] of Object.entries(manifests)) {
    const outPath = path.join(RELEASE_APPS_DIR, fileName)
    writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    manifestPaths.push(outPath)
  }

  // Validate 100% URL & filename consistency before upload
  const tag = `v${targetVersion}`
  const expectedExeSuffix = `/releases/download/${tag}/${names.nsisExe}`
  const expectedApkSuffix = `/releases/download/${tag}/${names.apk}`
  assert(manifests['latest.json'].platforms['windows-x86_64'].url.endsWith(expectedExeSuffix))
  assert(manifests['latest-ghproxy.json'].platforms['windows-x86_64'].url.startsWith(MIRROR_PREFIXES.ghproxy))
  assert(manifests['latest-ghproxy.json'].platforms['windows-x86_64'].url.endsWith(expectedExeSuffix))
  assert(manifests['latest-isteed.json'].platforms['windows-x86_64'].url.startsWith(MIRROR_PREFIXES.isteed))
  assert(manifests['latest-isteed.json'].platforms['windows-x86_64'].url.endsWith(expectedExeSuffix))
  assert.equal(manifests['latest.json'].platforms['windows-x86_64'].signature, signature)
  assert(manifests['android-latest.json'].url.endsWith(expectedApkSuffix))
  assert.equal(manifests['android-latest.json'].sha256, apkSha256)
  assert.equal(manifests['android-latest.json'].versionCode, targetVersionCode)

  const uploadFiles = [exePath, sigPath, msiPath, apkPath, ...manifestPaths]
  console.log('[release] Verified all release artifacts and update manifests:')
  for (const file of uploadFiles) {
    console.log(`  - ${path.basename(file)} (${statSync(file).size} bytes)`)
  }

  if (opts.skipUpload) {
    console.log('[release] --skip-upload specified; skipping GitHub Release publish.')
    return
  }

  let releaseExists = false
  try {
    runCmd('gh', ['release', 'view', tag, '--repo', REPO_SLUG], { env, stdio: 'pipe', timeout: 60_000 })
    releaseExists = true
  } catch {
    releaseExists = false
  }

  if (releaseExists) {
    console.log(`[release] Updating existing GitHub Release ${tag} ...`)
    runCmd('gh', ['release', 'upload', tag, ...uploadFiles, '--repo', REPO_SLUG, '--clobber'], { env, timeout: 600_000 })
    runCmd('gh', ['release', 'edit', tag, '--repo', REPO_SLUG, '--title', `${APP_DISPLAY_NAME} ${tag}`, '--notes', notes], { env, timeout: 60_000 })
  } else {
    console.log(`[release] Creating GitHub Release ${tag} ...`)
    runCmd(
      'gh',
      [
        'release', 'create', tag,
        ...uploadFiles,
        '--repo', REPO_SLUG,
        '--title', `${APP_DISPLAY_NAME} ${tag}`,
        '--notes', notes,
      ],
      { env, timeout: 600_000 },
    )
  }

  console.log(`[release] Published: https://github.com/${REPO_SLUG}/releases/tag/${tag}`)
}

main()
