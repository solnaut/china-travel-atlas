import { useEffect, useRef, useState } from 'react'
import { Check, Download, ImageDown, MapPin, Mountain, Star, Upload, Utensils } from 'lucide-react'
import { provinces } from '../data'
import { exportBackup } from '../store/useAtlasStore'
import type { BackupMode, mergeBackup, StorageRecovery } from '../store/useAtlasStore'
import type { AtlasProgress, Place, ProvinceMeta } from '../types/atlas'
import { footprintSummary } from '../utils/footprint'
import { renderFootprintPoster } from '../utils/poster'
import { downloadBlob, downloadText } from '../utils/trip'
import { AtlasDialog } from './AtlasDialog'

interface Props {
  progress: AtlasProgress
  recovery: StorageRecovery | null
  places: Place[]
  onProvince(province: ProvinceMeta): void
  onRestore(source: string, mode: BackupMode): ReturnType<typeof mergeBackup>['stats'] | undefined
  onClose(): void
}

export function FootprintModal(props: Props) {
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState(false)
  const [preferredMode, setMode] = useState<BackupMode>('merge')
  const mode = props.recovery ? 'replace' : preferredMode
  const original = props.recovery?.original
  const backupSection = useRef<HTMLElement>(null)
  useEffect(() => {
    if (props.recovery) backupSection.current?.focus()
  }, [props.recovery])
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)
  const { sights, foods, wishes, visitedProvinces, wishedProvinces, regions } = footprintSummary(props.progress, props.places)

  async function savePoster() {
    setSaving(true)
    try {
      downloadBlob(await renderFootprintPoster(props.progress, props.places), '山河寻味-中国足迹海报.png')
      setError(false)
      setFeedback('足迹海报已生成。')
    } catch {
      setError(true)
      setFeedback('无法生成足迹海报，请重试。')
    } finally { setSaving(false) }
  }
  return <AtlasDialog title="我的中国足迹" className="footprint-dialog" onClose={props.onClose}>
    <div className="footprint-lead">
      <span><MapPin size={19} />已点亮的省份</span>
      <strong>{visitedProvinces.size} <small>/ 34</small></strong>
      <progress aria-label="全国省份点亮进度" max={34} value={visitedProvinces.size} />
    </div>
    <div className="footprint-metrics">
      <div><Mountain size={18} /><strong>{sights}</strong><span>去过景点</span></div>
      <div><Utensils size={18} /><strong>{foods}</strong><span>尝过美食</span></div>
      <div><Star size={18} /><strong>{wishes}</strong><span>心愿清单</span></div>
    </div>
    <button type="button" className="quiet-button footprint-poster" disabled={saving} onClick={savePoster}>
      <ImageDown size={16} />{saving ? '正在绘制海报' : '保存足迹海报 PNG'}</button>
    <section className="footprint-section"><h3>七大地理区</h3>
      <div className="region-progress">{regions.map(({ region, count, total }) =>
        <div key={region}><span>{region}</span><progress aria-label={region + '点亮进度'} max={total} value={count} />
          <strong>{count} / {total}</strong></div>)}</div>
      <small>台湾计入华东，香港与澳门计入华南。</small>
    </section>
    <section className="footprint-section"><h3>省份徽章</h3>
      <p>打卡点亮省份，收藏留下星标。点徽章飞往目的地。</p>
      <div className="province-wall">{provinces.map(province => {
        const done = visitedProvinces.has(province.name)
        const wish = wishedProvinces.has(province.name)
        return <button className={'province-stamp ' + (done ? 'is-visited' : wish ? 'is-wished' : '')} key={province.adcode}
          aria-label={province.name + (done ? ' 已点亮' : wish ? ' 心愿' : '')} onClick={() => props.onProvince(province)}>
          {done ? <Check size={13} /> : wish ? <Star size={13} /> : null}{province.shortName}
        </button>
      })}</div>
    </section>
    <section className="footprint-section" ref={backupSection} tabIndex={-1} aria-label="个人数据备份">
      <h3>个人数据备份</h3>
      {props.recovery && <p className="error-text">{original === null
        ? '无法访问本机存储。请先导出临时记录，恢复访问后再刷新页面。'
        : '原始记录无法读取，不能合并。请先导出原文留存，再用有效备份覆盖恢复。没有备份时，可导出并重新导入本次临时记录。'}</p>}
      <p>备份包含照片、笔记、打卡、心愿、行程与设置。</p>
      <label className="backup-mode">导入方式
        <select value={mode} disabled={importing || !!props.recovery} onChange={event => setMode(event.target.value as BackupMode)}>
          <option value="merge">合并到现有记录（推荐）</option>
          <option value="replace">全量覆盖恢复</option>
        </select>
      </label>
      {!props.recovery && <p>{mode === 'merge' ? '补入备份中的打卡、宝藏和行程，已有笔记、照片和设置优先。' : '用备份替换本机的全部个人记录和设置。'}</p>}
      <div className="backup-actions">
        {typeof original === 'string' && <button className="quiet-button"
          onClick={() => downloadText(original, '山河寻味-本机原始记录.txt', 'text/plain')}>
          <Download size={16} />导出本机原始记录</button>}
        <button className="quiet-button" onClick={() => downloadText(exportBackup(props.progress),
          props.recovery ? '山河寻味-临时记录.json' : '山河寻味-个人备份.json', 'application/json')}>
          <Download size={16} />{props.recovery ? '导出临时记录 JSON' : '导出个人数据 JSON'}</button>
        <label className="file-label"><Upload size={16} />从 JSON 恢复数据
          <input type="file" accept=".json,application/json" aria-label="从 JSON 恢复数据" disabled={importing || original === null}
            onChange={async event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file || (mode === 'replace' && !window.confirm(props.recovery
                ? '这份备份将覆盖无法读取的本机记录和本次临时更改。请确认已导出需要保留的内容。继续吗？'
                : '用这份备份替换本机个人记录？'))) return
              setImporting(true)
              try {
                if (file.size > 20_000_000) throw new Error('请选择 20 MB 以内的 JSON 备份。')
                const stats = props.onRestore(await file.text(), mode)
                setError(false)
                setFeedback(stats
                  ? '已合并 · 新增 ' + stats.addedVisited + ' 条打卡、' + stats.addedWished + ' 条心愿、' +
                    stats.addedCustomPlaces + ' 处宝藏、' + stats.addedTrips + ' 份行程。'
                  : '个人备份已覆盖恢复。')
              } catch (failure) {
                setError(true)
                setFeedback(failure instanceof Error && failure.name !== 'QuotaExceededError' ? failure.message : '本机存储空间不足，无法恢复这份备份。')
              } finally { setImporting(false) }
            }} /></label>
      </div>
      {feedback && <p role={error ? 'alert' : 'status'} className={error ? 'error-text' : ''}>{feedback}</p>}
    </section>
  </AtlasDialog>
}

