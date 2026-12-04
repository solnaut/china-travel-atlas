import { useState } from 'react'
import { Check, Download, MapPin, Mountain, Star, Upload, Utensils } from 'lucide-react'
import { provinces } from '../data'
import { exportBackup } from '../store/useAtlasStore'
import type { AtlasProgress, Place, ProvinceMeta } from '../types/atlas'
import { favorite, visited } from '../utils/filter'
import { downloadText } from '../utils/trip'
import { AtlasDialog } from './AtlasDialog'

interface Props {
  progress: AtlasProgress
  places: Place[]
  onProvince(province: ProvinceMeta): void
  onRestore(source: string): void
  onClose(): void
}

const regions = ['华北', '东北', '华东', '华中', '华南', '西南', '西北']
const geography = (province: ProvinceMeta) => province.region !== '港澳台'
  ? province.region : province.shortName === '台湾' ? '华东' : '华南'

export function FootprintModal(props: Props) {
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState(false)
  const finished = props.places.filter(place => visited(place, props.progress))
  const wished = props.places.filter(place => favorite(place, props.progress))
  const visitedProvinces = new Set(finished.map(place => place.province))
  const wishedProvinces = new Set(wished.map(place => place.province))
  const sights = finished.filter(place => place.type === 'attraction').length
  return <AtlasDialog title="我的中国足迹" className="footprint-dialog" onClose={props.onClose}>
    <div className="footprint-lead">
      <span><MapPin size={19} />已点亮的省份</span>
      <strong>{visitedProvinces.size} <small>/ 34</small></strong>
      <progress aria-label="全国省份点亮进度" max={34} value={visitedProvinces.size} />
    </div>
    <div className="footprint-metrics">
      <div><Mountain size={18} /><strong>{sights}</strong><span>去过景点</span></div>
      <div><Utensils size={18} /><strong>{finished.length - sights}</strong><span>尝过美食</span></div>
      <div><Star size={18} /><strong>{wished.length}</strong><span>心愿清单</span></div>
    </div>
    <section className="footprint-section"><h3>七大地理区</h3>
      <div className="region-progress">{regions.map(region => {
        const members = provinces.filter(province => geography(province) === region)
        const count = members.filter(province => visitedProvinces.has(province.name)).length
        return <div key={region}><span>{region}</span><progress aria-label={region + '点亮进度'} max={members.length} value={count} />
          <strong>{count} / {members.length}</strong></div>
      })}</div>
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
    <section className="footprint-section"><h3>个人数据备份</h3>
      <p>备份包含照片、笔记、打卡、心愿、行程与设置。恢复时会替换本机记录。</p>
      <div className="backup-actions">
        <button className="quiet-button" onClick={() => downloadText(exportBackup(props.progress), '山河寻味-个人备份.json', 'application/json')}>
          <Download size={16} />导出个人数据 JSON</button>
        <label className="file-label"><Upload size={16} />从 JSON 恢复数据
          <input type="file" accept=".json,application/json" aria-label="从 JSON 恢复数据"
            onChange={async event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file || !window.confirm('用这份备份替换本机个人记录？')) return
              try {
                if (file.size > 20_000_000) throw new Error('请选择 20 MB 以内的 JSON 备份。')
                props.onRestore(await file.text())
                setError(false)
                setFeedback('个人备份已恢复。')
              } catch (failure) {
                setError(true)
                setFeedback(failure instanceof Error && failure.name !== 'QuotaExceededError' ? failure.message : '本机存储空间不足，无法恢复这份备份。')
              }
            }} /></label>
      </div>
      {feedback && <p role={error ? 'alert' : 'status'} className={error ? 'error-text' : ''}>{feedback}</p>}
    </section>
  </AtlasDialog>
}

