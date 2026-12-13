import { useState } from 'react'
import type { Ref } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, ChevronUp, ClipboardCopy, Clock3, Download, FileDown, ImageDown, Plus, Printer, Route, Share2, Trash2, X } from 'lucide-react'
import type { Place, SavedTrip, SeasonMode } from '../types/atlas'
import { optimizeTrip } from '../utils/geo'
import { renderTripPoster } from '../utils/poster'
import { autoSplitTripDays, dayShareText, downloadBlob, downloadText, formatPrice, markdownTrip, pitfalls, placeCost,
  practicalSteps, scheduleNotice, seasonLabel, stopCostDetails, tripDays, tripSummary, yuan } from '../utils/trip'
import { AtlasDialog } from './AtlasDialog'

interface Props {
  ref?: Ref<HTMLElement>
  trip: SavedTrip
  trips: SavedTrip[]
  places: ReadonlyMap<string, Place>
  open: boolean
  hidden?: boolean
  onToggle(open: boolean): void
  onUpdate(trip: SavedTrip): void
  onSelect(id: string): void
  onCreate(): void
  onDelete(): void
  onRoutes(): void
  onPlace(place: Place): void
  onNotify(message: string): void
}

export function TripDock(props: Props) {
  const { trip, places, open, onToggle, onUpdate } = props
  const summary = tripSummary(trip, places)
  const [exportOpen, setExportOpen] = useState(false)
  const [preview, setPreview] = useState<{ day: number; text: string }>()
  const date = summary.dayMetrics[0]?.date ?? ''
  const [exporting, setExporting] = useState(false)
  const [byDay, setByDay] = useState(true)
  const [result, setResult] = useState<{ tripId: string; message: string }>()
  const [name, setName] = useState<{ tripId: string; text: string }>()
  const canSort = trip.stops.length >= 3
  const visibleResult = result?.tripId === trip.id ? result.message : ''

  function changeTrip(next: SavedTrip) {
    setResult(undefined)
    onUpdate(next)
  }

  function sort() {
    const { stops, beforeKm, afterKm } = optimizeTrip(trip.stops, places, byDay)
    onUpdate({ ...trip, stops })
    const distance = (km: number) => km.toFixed(1) + ' km'
    const message = '直线里程 ' + distance(beforeKm) + ' → ' + distance(afterKm) + '，节省 ' + distance(beforeKm - afterKm)
    setResult({ tripId: trip.id, message })
    if (!open) props.onNotify(message)
  }

  function exportMarkdown() {
    downloadText(markdownTrip(trip, places), trip.name + '.md', 'text/markdown')
    setExportOpen(false)
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdownTrip(trip, places))
      props.onNotify('已复制 Markdown 行程单。')
      setExportOpen(false)
    } catch { props.onNotify('剪贴板不可用，请使用下载 Markdown。') }
  }

  async function exportPoster() {
    setExportOpen(false)
    setExporting(true)
    try {
      downloadBlob(await renderTripPoster(trip, places), '山河寻味-' + trip.name + '.png')
      props.onNotify('行程长图已生成。')
    } catch { props.onNotify('无法生成行程长图，请重试。') }
    finally { setExporting(false) }
  }

  function setTime(id: string, value: string) {
    changeTrip({ ...trip, stops: trip.stops.map(stop =>
      stop.id === id ? { ...stop, scheduledTime: value || undefined } : stop) })
  }

  function adjustDays(delta: number) {
    const days = Math.min(99, Math.max(1, trip.days + delta))
    changeTrip({ ...trip, days, stops: [...trip.stops].sort((a, b) => a.day - b.day)
      .map(stop => ({ ...stop, day: Math.min(stop.day, days) })) })
  }

  return <section ref={props.ref} className={'trip-dock' + (open ? ' is-open' : '')} hidden={props.hidden} aria-label="逛吃行程画布"
    onKeyDown={event => {
      if (event.key !== 'Escape') return
      if (preview) { event.preventDefault(); setPreview(undefined) }
      else if (exportOpen) { event.preventDefault(); setExportOpen(false) }
    }}>
    <div className="dock-bar">
      <button type="button" className="dock-title" aria-expanded={open} onClick={() => onToggle(!open)}>
        <span className="dock-icon"><Route size={21} /></span>
        <span><small>逛吃行程画布</small><strong>{trip.name}</strong></span>
      </button>
      <div className="dock-metrics"><span>{summary.attractionCount} 景 · {summary.foodCount} 味</span>
        <span>建议 {summary.suggestedDays || '—'} 天</span></div>
      <div className="dock-budget">
        <small>人均预估</small><strong>{yuan(summary.perPersonTotal)}</strong>
        {summary.travelers > 1 && <small>同行 {yuan(summary.groupTotal)}</small>}
      </div>
      <div className="dock-quick">
        <button type="button" className="quiet-button" disabled={!canSort} onClick={sort}>顺路排序</button>
        <button type="button" className="quiet-button" aria-label="导出行程" aria-expanded={exportOpen} disabled={exporting}
          onClick={() => setExportOpen(!exportOpen)}><FileDown size={16} /><span>导出</span></button>
        <button type="button" className="icon-button dock-toggle" aria-label={open ? '收起行程' : '展开行程'} aria-expanded={open} onClick={() => onToggle(!open)}>
          {open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
      </div>
      {exportOpen && <div className="export-popover">
        <button className="quiet-button" onClick={exportMarkdown}><Download size={16} />下载 Markdown</button>
        <button className="quiet-button" onClick={copyMarkdown}><ClipboardCopy size={16} />复制 Markdown</button>
        <button className="quiet-button" onClick={exportPoster}><ImageDown size={16} />保存行程长图 PNG</button>
        <button className="quiet-button" onClick={() => { setExportOpen(false); window.print() }}><Printer size={16} />打印或另存 PDF</button>
      </div>}
    </div>
    <div className="dock-preferences">
      <label><span>门票季节</span><select value={summary.seasonMode} onChange={event =>
        changeTrip({ ...trip, seasonMode: event.target.value as SeasonMode })}>
        <option value="peak">旺季</option><option value="offPeak">淡季</option>
      </select></label>
      <label><span>出行人数</span><select value={summary.travelers} onChange={event =>
        changeTrip({ ...trip, travelers: Number(event.target.value) })}>
        {Array.from({ length: 10 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1} 人</option>)}
      </select></label>
    </div>

    {open && <div className="dock-panel">
      <div className="trip-toolbar">
        <label className="sr-only" htmlFor="saved-trips">切换行程</label>
        <select id="saved-trips" value={trip.id} onChange={event => props.onSelect(event.target.value)}>
          {props.trips.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
        <form className="rename-trip" onSubmit={event => {
          event.preventDefault()
          const text = name?.tripId === trip.id ? name.text.trim() : ''
          if (text) onUpdate({ ...trip, name: text })
          setName(undefined)
        }}>
          <input aria-label="行程名称" maxLength={120} value={name?.tripId === trip.id ? name.text : trip.name}
            onChange={event => setName({ tripId: trip.id, text: event.target.value })} />
          <button className="quiet-button" type="submit" disabled={name?.tripId !== trip.id || !name.text.trim()}>改名</button>
        </form>
        <button className="quiet-button" onClick={props.onCreate}><Plus size={15} />新建</button>
        <button className="icon-button" aria-label="删除当前行程" title="删除当前行程" onClick={() => {
          if (window.confirm('删除「' + trip.name + '」？')) props.onDelete()
        }}><Trash2 size={16} /></button>
      </div>
      <div className="trip-toolbar trip-options">
        <span className="inline-label"><CalendarDays size={16} />{trip.days} 天</span>
        <button className="quiet-button" disabled={trip.days <= 1} onClick={() => adjustDays(-1)}>减一天</button>
        <button className="quiet-button" disabled={trip.days >= 99} onClick={() => adjustDays(1)}>加一天</button>
        <select aria-label="顺路排序范围" value={byDay ? 'day' : 'all'} onChange={event => setByDay(event.target.value === 'day')}>
          <option value="day">按天优化</option><option value="all">整段优化</option>
        </select>
        <button className="quiet-button" disabled={!canSort} onClick={sort}><Route size={15} />顺路排序</button>
        <button className="quiet-button" disabled={!trip.stops.length} onClick={() => {
          const split = autoSplitTripDays(trip.stops, places)
          onUpdate({ ...trip, ...split })
          setResult({ tripId: trip.id, message: '已按约 8 小时分成 ' + split.days + ' 天。' })
        }}>智能分天</button>
        <button className="quiet-button" onClick={props.onRoutes}>导入精选路线</button>
        <button className="quiet-button" disabled={!trip.stops.length} onClick={() => {
          if (window.confirm('清空这份行程的全部站点？')) changeTrip({ ...trip, stops: [] })
        }}>清空站点</button>
      </div>
      <div className="timeline-guide">
        <div className="timeline-heading">
          <strong><Clock3 size={16} />赶得上吗？</strong>
          <label>出发日期<input type="date" aria-label="出发日期" value={date} min="0001-01-01" max="9999-12-31"
            onChange={event => changeTrip({ ...trip, startDate: event.target.value || undefined })} /></label>
          {trip.startDate && <button type="button" className="icon-button schedule-clear" aria-label="清除出发日期"
            onClick={() => changeTrip({ ...trip, startDate: undefined })}><X size={15} /></button>}
        </div>
        {trip.startDate && !date && <p className="error-text">原日期格式无法识别，请重新设置或清除。</p>}
        <p>填入两站的计划时间即可核对。{scheduleNotice}</p>
      </div>
      <div className="trip-totals"><span>景点 {yuan(summary.attractionTotal)} · 餐饮 {yuan(summary.foodTotal)}</span>
        {visibleResult && <strong role="status">{visibleResult}</strong>}</div>
      {!trip.stops.length && <p className="trip-empty">从探索卡片加入景点或美食，也可直接导入一条精选路线。</p>}
      {summary.dayMetrics.map(({ day, title, timeline, conflicts, hours, pace, distanceKm, maxJumpKm, hasLongJump }) => {
        const stops = timeline.map(item => item.stop)
        function move(index: number, delta: number) {
          const next = [...stops]
          const target = index + delta
          const original = next[index]
          next[index] = next[target]
          next[target] = original
          let position = 0
          changeTrip({ ...trip, stops: trip.stops.map(stop => stop.day === day ? next[position++] : stop) })
        }
        return <section className="trip-day" key={day}>
          <div className="trip-day-heading">
            <h3>{title}</h3>
            <span className="conflict-count" aria-live="polite">{conflicts ? conflicts + ' 处冲突' : ''}</span>
            <span className="pace-chip" data-pace={pace}>{pace}</span>
            <small>{stops.length} 站 · {hours.toLocaleString('zh-CN', { maximumFractionDigits: 1 })} 小时 · {Math.round(distanceKm)} km</small>
            {hasLongJump && <small className="trip-jump" title={'最长单段直线 ' + Math.round(maxJumpKm) + ' km'}>含跨城移动</small>}
            {stops.length > 0 && <button type="button" className="compact-button share-day" aria-label={'分享第 ' + day + ' 天'}
              onClick={() => setPreview({ day, text: dayShareText(trip, places, day) })}><Share2 size={14} />分享当天</button>}
          </div>
          {!stops.length && <p>当天还没有安排。</p>}
          {timeline.map(({ stop, start, detail, status, message }, index) => {
            const place = places.get(stop.placeId)
            if (!place) return null
            return <article className={'trip-stop ' + place.type} key={stop.id}>
              <span className="stop-index">{index + 1}</span>
              <div className="stop-details">
                <button className="stop-name" onClick={() => props.onPlace(place)}>{place.name}</button>
                <small>{place.city} · {formatPrice(placeCost(place, summary.seasonMode))}</small>
                <div className="stop-time">
                  <label>计划<input type="time" value={start} aria-label={place.name + '计划时间'}
                    onChange={event => setTime(stop.id, event.target.value)} /></label>
                  {stop.scheduledTime && <button type="button" className="icon-button schedule-clear"
                    aria-label={'清除' + place.name + '计划时间'} onClick={() => setTime(stop.id, '')}><X size={15} /></button>}
                  {detail && <small>{detail}</small>}
                </div>
                {message && <p className="timing-gap" data-status={status}>{message}</p>}
                <input placeholder="给这一站留个备忘" aria-label={place.name + '单站备忘'} maxLength={10000} value={stop.note}
                  onChange={event => changeTrip({ ...trip, stops: trip.stops.map(item => item.id === stop.id ? { ...item, note: event.target.value } : item) })} />
              </div>
              <div className="stop-tools">
                <select aria-label={place.name + '所属天数'} value={stop.day} onChange={event =>
                  changeTrip({ ...trip, stops: trip.stops.map(item => item.id === stop.id ? { ...item, day: Number(event.target.value) } : item) })}>
                  {tripDays(trip).map(value => <option value={value} key={value}>Day {value}</option>)}
                </select>
                <div>
                  <button className="icon-button" aria-label={place.name + '上移'} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
                  <button className="icon-button" aria-label={place.name + '下移'} disabled={index === stops.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
                  <button className="icon-button" aria-label={'移除' + place.name} onClick={() =>
                    changeTrip({ ...trip, stops: trip.stops.filter(item => item.id !== stop.id) })}><X size={14} /></button>
                </div>
              </div>
            </article>
          })}
        </section>
      })}
    </div>}
    {preview && <AtlasDialog title="单日分享预览" className="day-share" onClose={() => setPreview(undefined)}>
      <p>只导出下方内容。含地点名称、城市和计划时刻，不含私人备忘、照片或其他天的安排。请先核对自定义地点。</p>
      <pre>{preview.text}</pre>
      <div className="dialog-actions">
        <button type="button" className="quiet-button" onClick={() => setPreview(undefined)}>返回调整</button>
        <button type="button" className="primary-button" onClick={() =>
          downloadText(preview.text, '山河寻味-第' + preview.day + '天.txt', 'text/plain')}>
          <Download size={16} />下载单日文本</button>
      </div>
    </AtlasDialog>}
  </section>
}

export function PrintableTrip({ trip, places }: Pick<Props, 'trip' | 'places'>) {
  const summary = tripSummary(trip, places)
  return <article className="print-trip">
    <header><p>山河寻味 · 逛吃攻略单</p><h1>{trip.name}</h1>
      <p>{seasonLabel(summary.seasonMode)} · {summary.travelers} 人 · 景点 {yuan(summary.attractionTotal)} · 餐饮 {yuan(summary.foodTotal)}</p>
      <p>人均 <b>{yuan(summary.perPersonTotal)}</b> · 同行总计 <b>{yuan(summary.groupTotal)}</b></p>
      <p>{summary.attractionCount} 景 · {summary.foodCount} 味 · 建议 {summary.suggestedDays} 天</p>
      <small>预算包含门票、必花附加费和餐饮，不含住宿与城市间交通。</small>
      {summary.notice && <p>{summary.notice}</p>}</header>
    {summary.dayMetrics.map(({ day, title, timeline, hours, pace, distanceKm, hasLongJump }) => {
      return <section key={day}><h2>{title}</h2>
        <p>{hours} 小时 · {pace} · 站间直线 {Math.round(distanceKm)} km{hasLongJump ? ' · 含跨城移动' : ''}</p>
        {!timeline.length && <p>当天还没有安排。</p>}
        {timeline.map(({ stop, line }, index) => {
          const place = places.get(stop.placeId)
          if (!place) return null
          return <div className="print-stop" key={stop.id}>
            <h3>{index + 1}. {place.name} · {place.city}</h3><p>{stopCostDetails(place, summary.seasonMode)}</p>
            {place.type === 'attraction' && place.pricing.extraCosts.length > 0 && <ul>
              {place.pricing.extraCosts.map((extra, index) => <li key={index}>{extra.name} {yuan(extra.price)} · {extra.required ? '必花' : '可选'}</li>)}</ul>}
            {line && <p>{line}</p>}
            {stop.note && <p>备忘 · {stop.note}</p>}
            {practicalSteps(place).length > 0 && <p>{place.type === 'attraction' ? '游玩动线' : '点单口诀'} · {practicalSteps(place).join(' → ')}</p>}
            {pitfalls(place).length > 0 && <p>避坑 · {pitfalls(place).join('；')}</p>}
          </div>
        })}</section>
    })}
  </article>
}

