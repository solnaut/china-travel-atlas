import { Capacitor } from '@capacitor/core'
import type { DownloadEvent, Update } from '@tauri-apps/plugin-updater'

export type RuntimePlatform = 'tauri' | 'capacitor' | 'web'

export interface AndroidReleaseManifest {
  version: string
  versionCode: number
  pubDate: string
  notes: string
  sha256: string
  url: string
  mirrorUrls?: string[]
  releasePageUrl?: string
}

export interface DownloadOption {
  label: string
  url: string
  isPrimary?: boolean
}

export interface DesktopUpdateInfo {
  platform: 'tauri'
  currentVersion: string
  version: string
  pubDate: string
  notes: string
  releasePageUrl: string
  handle: Update
}

export interface AndroidUpdateInfo {
  platform: 'capacitor'
  currentVersion: string
  version: string
  versionCode: number
  pubDate: string
  notes: string
  sha256: string
  matchedRouteLabel: string
  downloads: DownloadOption[]
  releasePageUrl: string
}

export type AppUpdateInfo = DesktopUpdateInfo | AndroidUpdateInfo

export type UpdateCheckOutcome =
  | { status: 'available'; update: AppUpdateInfo }
  | { status: 'up-to-date'; currentVersion: string }
  | { status: 'error'; message: string; releasePageUrl: string }

export const RELEASE_PAGE_URL = 'https://github.com/solnaut/china-travel-atlas/releases/latest'

const ANDROID_ENDPOINTS = [
  {
    id: 'official',
    label: '官方直连',
    manifestUrl: 'https://github.com/solnaut/china-travel-atlas/releases/latest/download/android-latest.json',
    prefix: '',
  },
  {
    id: 'gh-proxy',
    label: '国内镜像 1',
    manifestUrl: 'https://gh-proxy.com/https://github.com/solnaut/china-travel-atlas/releases/latest/download/android-latest.json',
    prefix: 'https://gh-proxy.com/',
  },
  {
    id: 'isteed',
    label: '国内镜像 2',
    manifestUrl: 'https://cors.isteed.cc/https://github.com/solnaut/china-travel-atlas/releases/latest/download/android-latest.json',
    prefix: 'https://cors.isteed.cc/',
  },
] as const

export function getAppVersion(): string {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.1.0'
}

export function getAppVersionCode(): number {
  return typeof __APP_VERSION_CODE__ === 'number' && Number.isFinite(__APP_VERSION_CODE__) ? __APP_VERSION_CODE__ : 1
}

export function detectRuntimePlatform(): RuntimePlatform {
  if (typeof window === 'undefined') return 'web'
  if ('__TAURI_INTERNALS__' in window) return 'tauri'
  try {
    if (Capacitor.isNativePlatform()) return 'capacitor'
  } catch {
    // Ignore environments where Capacitor bridge is unavailable.
  }
  return 'web'
}

export function compareSemver(a: string, b: string): number {
  const parse = (value: string) => {
    const clean = value.trim().replace(/^v/i, '')
    const [core, prerelease = ''] = clean.split('-', 2)
    const parts = core.split('.').map(segment => {
      const parsed = Number.parseInt(segment, 10)
      return Number.isFinite(parsed) ? parsed : 0
    })
    return {
      major: parts[0] ?? 0,
      minor: parts[1] ?? 0,
      patch: parts[2] ?? 0,
      prerelease,
    }
  }
  const left = parse(a)
  const right = parse(b)
  if (left.major !== right.major) return left.major > right.major ? 1 : -1
  if (left.minor !== right.minor) return left.minor > right.minor ? 1 : -1
  if (left.patch !== right.patch) return left.patch > right.patch ? 1 : -1
  if (left.prerelease === right.prerelease) return 0
  if (!left.prerelease) return 1
  if (!right.prerelease) return -1
  return left.prerelease > right.prerelease ? 1 : -1
}

export function isNewerAndroidRelease(
  currentVersion: string,
  currentVersionCode: number,
  manifest: Pick<AndroidReleaseManifest, 'version' | 'versionCode'>,
): boolean {
  const versionDiff = compareSemver(manifest.version, currentVersion)
  if (versionDiff > 0) return true
  if (versionDiff < 0) return false
  return Number.isFinite(manifest.versionCode) && manifest.versionCode > currentVersionCode
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json() as T
  } finally {
    window.clearTimeout(timer)
  }
}

function buildAndroidDownloads(manifest: AndroidReleaseManifest, matchedPrefix: string): DownloadOption[] {
  const seen = new Set<string>()
  const raw: DownloadOption[] = []
  const pushOption = (label: string, url?: string, isPrimary = false) => {
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return
    seen.add(url)
    raw.push({ label, url, isPrimary })
  }

  const mirrors = Array.isArray(manifest.mirrorUrls) ? manifest.mirrorUrls : []
  const matchedMirror = matchedPrefix
    ? mirrors.find(item => item.startsWith(matchedPrefix)) ?? `${matchedPrefix}${manifest.url}`
    : manifest.url

  if (matchedPrefix) {
    const matchedLabel = ANDROID_ENDPOINTS.find(item => item.prefix === matchedPrefix)?.label ?? '推荐镜像'
    pushOption(`一键下载新版 APK（${matchedLabel}）`, matchedMirror, true)
  } else {
    pushOption('一键下载新版 APK（官方直连）', manifest.url, true)
  }

  pushOption('官方 GitHub 下载', manifest.url)
  mirrors.forEach((mirrorUrl, index) => {
    const known = ANDROID_ENDPOINTS.find(item => item.prefix && mirrorUrl.startsWith(item.prefix))
    pushOption(`备用线路：${known?.label ?? `镜像 ${index + 1}`}`, mirrorUrl)
  })
  return raw
}

async function checkTauriUpdate(): Promise<UpdateCheckOutcome> {
  const currentVersion = getAppVersion()
  try {
    const { check } = await import('@tauri-apps/plugin-updater')
    const update = await check({ timeout: 8000 })
    if (!update) {
      return { status: 'up-to-date', currentVersion }
    }
    return {
      status: 'available',
      update: {
        platform: 'tauri',
        currentVersion,
        version: update.version,
        pubDate: update.date ?? '',
        notes: update.body?.trim() || '包含性能优化与问题修复。',
        releasePageUrl: RELEASE_PAGE_URL,
        handle: update,
      },
    }
  } catch {
    return {
      status: 'error',
      message: '无法连接更新服务器，可开启代理后重试或稍后再试。',
      releasePageUrl: RELEASE_PAGE_URL,
    }
  }
}

async function checkAndroidUpdate(): Promise<UpdateCheckOutcome> {
  const currentVersion = getAppVersion()
  const currentVersionCode = getAppVersionCode()

  for (const endpoint of ANDROID_ENDPOINTS) {
    try {
      const manifest = await fetchJsonWithTimeout<AndroidReleaseManifest>(endpoint.manifestUrl, 8000)
      if (!manifest || typeof manifest.version !== 'string' || typeof manifest.url !== 'string') {
        continue
      }
      if (!isNewerAndroidRelease(currentVersion, currentVersionCode, manifest)) {
        return { status: 'up-to-date', currentVersion }
      }
      const releasePageUrl = manifest.releasePageUrl || RELEASE_PAGE_URL
      return {
        status: 'available',
        update: {
          platform: 'capacitor',
          currentVersion,
          version: manifest.version,
          versionCode: Number(manifest.versionCode) || currentVersionCode,
          pubDate: manifest.pubDate ?? '',
          notes: manifest.notes?.trim() || '包含体验优化与问题修复。',
          sha256: manifest.sha256 ?? '',
          matchedRouteLabel: endpoint.label,
          downloads: buildAndroidDownloads(manifest, endpoint.prefix),
          releasePageUrl,
        },
      }
    } catch {
      // Try next endpoint automatically.
    }
  }

  return {
    status: 'error',
    message: '无法连接更新服务器，可开启代理后重试或稍后再试。',
    releasePageUrl: RELEASE_PAGE_URL,
  }
}

export async function checkForAppUpdate(platform = detectRuntimePlatform()): Promise<UpdateCheckOutcome> {
  if (platform === 'tauri') return checkTauriUpdate()
  if (platform === 'capacitor') return checkAndroidUpdate()
  return { status: 'up-to-date', currentVersion: getAppVersion() }
}

export async function installDesktopUpdate(
  update: DesktopUpdateInfo,
  onProgress: (progress: { downloaded: number; total?: number; percent?: number; stage: 'downloading' | 'installing' }) => void,
): Promise<void> {
  let downloaded = 0
  let total: number | undefined

  await update.handle.downloadAndInstall((event: DownloadEvent) => {
    if (event.event === 'Started') {
      total = event.data.contentLength ?? undefined
      downloaded = 0
      onProgress({ downloaded, total, percent: total ? 0 : undefined, stage: 'downloading' })
    } else if (event.event === 'Progress') {
      downloaded += event.data.chunkLength
      const percent = total && total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : undefined
      onProgress({ downloaded, total, percent, stage: 'downloading' })
    } else if (event.event === 'Finished') {
      onProgress({ downloaded: total ?? downloaded, total, percent: 100, stage: 'installing' })
    }
  })

  const { relaunch } = await import('@tauri-apps/plugin-process')
  await relaunch()
}

export async function openExternalUrl(url: string, platform = detectRuntimePlatform()): Promise<void> {
  if (platform === 'tauri') {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener')
      await openUrl(url)
      return
    } catch {
      // Fall back to window.open below.
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
