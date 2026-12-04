import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react'
import {
  checkForAppUpdate,
  detectRuntimePlatform,
  getAppVersion,
  installDesktopUpdate,
  openExternalUrl,
  RELEASE_PAGE_URL,
} from '../utils/appUpdater'
import type { AppUpdateInfo } from '../utils/appUpdater'

interface FeedbackState {
  tone: 'info' | 'error'
  text: string
  linkUrl?: string
}

interface DownloadProgress {
  downloaded: number
  total?: number
  percent?: number
  stage: 'downloading' | 'installing'
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function AppUpdater() {
  const platform = useMemo(() => detectRuntimePlatform(), [])
  const currentVersion = useMemo(() => getAppVersion(), [])
  const [checking, setChecking] = useState(false)
  const [available, setAvailable] = useState<AppUpdateInfo | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackState | null>(null)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState('')
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const feedbackTimer = useRef<number | undefined>(undefined)
  const availableRef = useRef<AppUpdateInfo | null>(null)

  const closePreviousHandle = useCallback((next: AppUpdateInfo | null) => {
    const prev = availableRef.current
    if (prev?.platform === 'tauri' && prev !== next) {
      void prev.handle.close().catch(() => {})
    }
    availableRef.current = next
  }, [])

  const showFeedback = useCallback((next: FeedbackState, durationMs = 5200) => {
    window.clearTimeout(feedbackTimer.current)
    setFeedback(next)
    feedbackTimer.current = window.setTimeout(() => setFeedback(null), durationMs)
  }, [])

  const runCheck = useCallback(async (manual: boolean) => {
    if (platform === 'web' || checking || installing) return
    setChecking(true)
    if (manual) setFeedback(null)
    try {
      const outcome = await checkForAppUpdate(platform)
      if (outcome.status === 'available') {
        closePreviousHandle(outcome.update)
        setAvailable(outcome.update)
        setInstallError('')
        setProgress(null)
        setDialogOpen(true)
      } else if (manual) {
        if (outcome.status === 'up-to-date') {
          showFeedback({ tone: 'info', text: `当前已是最新版本 v${outcome.currentVersion}` })
        } else {
          showFeedback({ tone: 'error', text: outcome.message, linkUrl: outcome.releasePageUrl }, 7000)
        }
      }
    } finally {
      setChecking(false)
    }
  }, [checking, closePreviousHandle, installing, platform, showFeedback])

  useEffect(() => {
    if (platform === 'web') return
    const timer = window.setTimeout(() => {
      void runCheck(false)
    }, 3000)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(feedbackTimer.current)
    }
    // Run silent check once on native app startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform])

  useEffect(() => {
    return () => {
      closePreviousHandle(null)
    }
  }, [closePreviousHandle])

  if (platform === 'web') return null

  async function handleDesktopInstall() {
    if (!available || available.platform !== 'tauri' || installing) return
    setInstalling(true)
    setInstallError('')
    setProgress({ downloaded: 0, percent: 0, stage: 'downloading' })
    try {
      await installDesktopUpdate(available, next => setProgress(next))
    } catch {
      setInstalling(false)
      setInstallError('下载或安装更新失败，可检查网络或前往发布页手动下载安装包。')
    }
  }

  return <>
    <div className="app-updater-corner">
      <button
        type="button"
        className="app-updater-trigger"
        disabled={checking || installing}
        onClick={() => {
          if (available) {
            setDialogOpen(true)
          } else {
            void runCheck(true)
          }
        }}
        title={available ? `发现新版本 v${available.version}` : '检查应用更新'}
      >
        <RefreshCw size={12} className={checking ? 'app-updater-spin' : undefined} />
        <span>v{currentVersion}</span>
        <span className="app-updater-sep">·</span>
        <span>
          {checking ? '检查中…' : available ? `新版 v${available.version}` : '检查更新'}
        </span>
        {available && <span className="app-updater-dot" aria-hidden="true" />}
      </button>

      {feedback && (
        <div className={`app-updater-feedback is-${feedback.tone}`} role="status">
          <span>{feedback.text}</span>
          {feedback.linkUrl && (
            <button
              type="button"
              className="app-updater-inline-link"
              onClick={() => void openExternalUrl(feedback.linkUrl!, platform)}
            >
              发布页
            </button>
          )}
          <button
            type="button"
            className="app-updater-close-mini"
            aria-label="关闭提示"
            onClick={() => setFeedback(null)}
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>

    {dialogOpen && available && (
      <div className="app-updater-backdrop" role="dialog" aria-modal="true" aria-labelledby="app-updater-title">
        <div className="app-updater-card">
          <div className="app-updater-header">
            <div className="app-updater-title-group">
              <span className="app-updater-icon"><Sparkles size={17} /></span>
              <div>
                <h3 id="app-updater-title">发现山河寻味新版本</h3>
                <small>
                  v{available.currentVersion} → v{available.version}
                  {available.platform === 'capacitor' ? `（${available.matchedRouteLabel}）` : ''}
                </small>
              </div>
            </div>
            {!installing && (
              <button
                type="button"
                className="icon-button"
                aria-label="关闭更新窗口"
                onClick={() => setDialogOpen(false)}
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className="app-updater-body">
            <div className="app-updater-notes">
              <strong>更新说明</strong>
              <p>{available.notes}</p>
            </div>

            {available.platform === 'tauri' && progress && (
              <div className="app-updater-progress">
                <div className="section-row">
                  <small>{progress.stage === 'installing' ? '正在安装并准备重启…' : '正在下载更新包…'}</small>
                  <small>
                    {progress.percent !== undefined ? `${progress.percent}%` : formatMegabytes(progress.downloaded)}
                    {progress.total ? ` · ${formatMegabytes(progress.downloaded)} / ${formatMegabytes(progress.total)}` : ''}
                  </small>
                </div>
                <progress max={100} value={progress.percent ?? 0} />
              </div>
            )}

            {installError && <div className="error-text">{installError}</div>}

            {available.platform === 'capacitor' && available.downloads.length > 1 && (
              <div className="app-updater-mirrors">
                <small>备用下载线路：</small>
                <div className="chips">
                  {available.downloads.slice(1).map(option => (
                    <button
                      key={option.url}
                      type="button"
                      className="chip"
                      onClick={() => void openExternalUrl(option.url, platform)}
                    >
                      <ExternalLink size={11} />
                      <span>{option.label}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className="chip"
                    onClick={() => void openExternalUrl(available.releasePageUrl || RELEASE_PAGE_URL, platform)}
                  >
                    <ExternalLink size={11} />
                    <span>GitHub 发布页</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="app-updater-actions">
            <button
              type="button"
              className="quiet-button"
              disabled={installing}
              onClick={() => setDialogOpen(false)}
            >
              稍后
            </button>

            {available.platform === 'tauri' ? (
              <>
                {installError && (
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => void openExternalUrl(available.releasePageUrl, platform)}
                  >
                    <ExternalLink size={14} />
                    <span>前往发布页</span>
                  </button>
                )}
                <button
                  type="button"
                  className="primary-button"
                  disabled={installing}
                  onClick={() => void handleDesktopInstall()}
                >
                  <Download size={15} />
                  <span>{installing ? '正在更新…' : '立即更新并重启'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  const primary = available.downloads[0]?.url || available.releasePageUrl
                  void openExternalUrl(primary, platform)
                }}
              >
                <Download size={15} />
                <span>一键下载新版 APK</span>
              </button>
            )}
          </div>
        </div>
      </div>
    )}
  </>
}
