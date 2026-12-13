import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Camera, Clock3, MapPin, Mountain, Pencil, RotateCcw, Ticket, Trash2, TriangleAlert, Utensils, X } from 'lucide-react'
import type { Place, SeasonMode } from '../types/atlas'
import { haversine, nearbyPlaces } from '../utils/geo'
import { compressImage } from '../utils/image'
import { formatPrice, placeCost, requiredExtras, seasonLabel, yuan } from '../utils/trip'
import { ArtworkCover } from './ArtworkCover'
import { PlaceActions } from './PlaceActions'
import type { PlaceActionProps } from './PlaceActions'

interface Props extends PlaceActionProps {
  seasonMode: SeasonMode
  place: Place
  places: Place[]
  canBack: boolean
  onBack(): void
  onClose(): void
  onOpen(place: Place): void
  onLocate(place: Place): void
  onImage(id: string, image: string): void
  onEdit(): void
  onDelete(): void
  onNote(id: string, note: string): void
}

function List({ items, ordered }: { items: string[]; ordered?: boolean }) {
  if (!items.length) return null
  const Tag = ordered ? 'ol' : 'ul'
  return <Tag className={ordered ? 'guide-steps' : 'guide-list'}>{items.map((item, index) => <li key={index}>{item}</li>)}</Tag>
}

function Warnings({ items }: { items: string[] }) {
  return items.length > 0 && <div className="warning-note"><h4><TriangleAlert size={16} /> 避坑提醒</h4><List items={items} /></div>
}

function AttractionGuide({ place, seasonMode }: { place: Extract<Place, { type: 'attraction' }>; seasonMode: SeasonMode }) {
  const { pricing, guide } = place
  return <>
    <section className="detail-block">
      <div className="section-row"><h3><Ticket size={19} /> 透明花费</h3><span className="chip">抢票难度 · {pricing.bookingDifficulty}</span></div>
      <div className="cost-grid">
        <div><small>{seasonLabel(seasonMode)}预估 · 含必花</small><strong>{formatPrice(placeCost(place, seasonMode))}</strong></div>
        <div><small>旺季大门票</small><strong>{formatPrice(pricing.ticketPeak)}</strong></div>
        <div><small>淡季大门票</small><strong>{formatPrice(pricing.ticketOffPeak)}</strong></div>
      </div>
      {pricing.freePolicy && <p><b>免票与优待</b> · {pricing.freePolicy}</p>}
      {pricing.extraCosts.length > 0 && <div className="extras-list">
        <h4>额外开销 · 必花 {yuan(requiredExtras(place))}</h4>
        {pricing.extraCosts.map((extra, index) => <div className="section-row" key={index}>
          <span>{extra.name}</span><span><small className={extra.required ? 'required-extra' : ''}>{extra.required ? '必花' : '可选'}</small> {yuan(extra.price)}</span>
        </div>)}
      </div>}
      {pricing.bookingTip && <p><b>预约办法</b> · {pricing.bookingTip}</p>}
    </section>
    <section className="detail-block">
      <h3><Mountain size={19} /> 游玩攻略</h3>
      {guide.duration && <div className="chips"><span className="chip"><Clock3 size={14} />{guide.duration}</span>
        <span className="chip">体力 · {guide.physicalLevel}</span></div>}
      {guide.suitableFor.length > 0 && <p><b>适合</b> · {guide.suitableFor.join('、')}</p>}
      {guide.routeSteps.length > 0 && <><h4>推荐动线</h4><List items={guide.routeSteps} ordered /></>}
      {guide.tips.length > 0 && <><h4>实用贴士</h4><List items={guide.tips} /></>}
      <Warnings items={guide.avoidPitfalls} />
    </section>
  </>
}

function FoodGuide({ place }: { place: Extract<Place, { type: 'food' }> }) {
  return <>
    <section className="detail-block">
      <h3><Utensils size={19} /> 寻味概览</h3>
      <div className="cost-grid">
        <div><small>人均参考</small><strong>{yuan(place.avgPrice)}</strong></div>
        <div><small>价格区间</small><strong>{yuan(place.pricePerPerson[0])}–{yuan(place.pricePerPerson[1])}</strong></div>
        <div><small>辣度</small><strong>{place.spicyLevel ? '🌶'.repeat(place.spicyLevel) : '不辣'}</strong></div>
      </div>
      {place.flavors.length > 0 && <div className="chips">{place.flavors.map(flavor => <span className="tag" key={flavor}>{flavor}</span>)}</div>}
      {place.bestTimes.length > 0 && <p><b>最佳时段</b> · {place.bestTimes.join('、')}</p>}
      {place.recommendedAreas.length > 0 && <><h4>推荐街区与老字号</h4><List items={place.recommendedAreas} /></>}
    </section>
    <section className="detail-block">
      <h3>地道吃法与点单口诀</h3>
      {place.howToOrder.length ? <List items={place.howToOrder} ordered /> : <p>还没有收录点单贴士。</p>}
      <Warnings items={place.avoidPitfalls} />
    </section>
  </>
}

function Related({ title, places, ...props }: Pick<Props, 'progress' | 'onOpen' | 'seasonMode'> & {
  title: string; places: { place: Place; km: number }[]
}) {
  if (!places.length) return null
  return <section className="detail-block">
    <h3>{title}</h3>
    <div className="related-list">{places.map(({ place, km }) => <button type="button"
      className={'related-card ' + place.type} key={place.id} onClick={() => props.onOpen(place)}>
      <ArtworkCover {...place} imageUrl={props.progress.customImagesById[place.id]} mode={props.progress.coverMode} />
      <span><strong>{place.name}</strong><small>{place.city} · {km.toFixed(km < 10 ? 1 : 0)} km · {formatPrice(placeCost(place, props.seasonMode))}</small></span>
      <ArrowUpRight size={15} />
    </button>)}</div>
  </section>
}

export function PlaceDetailDrawer(props: Props) {
  const { place, places, progress } = props
  const top = useRef<HTMLDivElement>(null)
  const [photoStatus, setPhotoStatus] = useState('')
  const [uploading, setUploading] = useState(false)
  useEffect(() => {
    top.current?.scrollTo(0, 0)
    setPhotoStatus('')
  }, [place.id])
  const nearby = nearbyPlaces(place, places)
  const related = (type: Place['type'], ids: string[]) => {
    const editorial = ids.map(id => places.find(item => item.id === id)).filter((item): item is Place => !!item)
      .map(item => ({ place: item, km: haversine(item.coords, place.coords) }))
    return [...editorial, ...nearby].filter((entry, index, all) => entry.place.type === type &&
      all.findIndex(other => other.place.id === entry.place.id) === index).slice(0, 3)
  }
  const food = place.type === 'food'
  const isCustom = progress.customPlaces.some(item => item.id === place.id)
  return <aside className="detail-drawer" aria-label={place.name + '详情'}>
    <header className="drawer-bar">
      {props.canBack ? <button className="quiet-button" onClick={props.onBack}><ArrowLeft size={17} />返回上一处</button>
        : <span><MapPin size={15} />{place.province} · {place.city}</span>}
      <button className="icon-button" aria-label="关闭详情" onClick={props.onClose}><X size={19} /></button>
    </header>
    <div className="drawer-scroll" ref={top}>
      <div className={'detail-hero ' + place.type}>
        <ArtworkCover {...place} imageUrl={progress.customImagesById[place.id]} mode={progress.coverMode} eager />
        <div className="detail-photo-actions">
        {progress.customImagesById[place.id] && <button type="button" className="photo-upload" disabled={uploading} onClick={() => {
          props.onImage(place.id, '')
          setPhotoStatus('已恢复默认图。')
        }}><RotateCcw size={15} />恢复默认图</button>}
        <label className="photo-upload"><Camera size={16} />{uploading ? '正在压缩' : '换成我的照片'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" aria-label="上传个人照片"
            disabled={uploading} onChange={async event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              setUploading(true)
              try {
                props.onImage(place.id, await compressImage(file))
                setPhotoStatus(progress.coverMode === 'illustration' ? '照片已保存，切换实景图即可查看。' : '照片已保存。')
              } catch { setPhotoStatus('无法读取这张图片，请换一张 30 MB 以内的图片。') }
              finally { setUploading(false) }
            }} /></label></div>
      </div>
      {photoStatus && <p className="detail-feedback" role="status">{photoStatus}</p>}
      <div className="detail-body">
        <div className={place.type}>
          <div className="chips"><span className="tag">{food ? '美食' : '景点'}</span><span className="tag">{place.category}</span>
            {!food && place.rating > 0 && <span className="tag place-rating" title="编辑评分">★ {place.rating.toFixed(1)}</span>}
            {!food && <span className="tag">最佳季节 · {place.bestSeasons.join('、')}</span>}
          </div>
          <div className="section-row detail-title"><h2>{place.name}</h2><strong className="place-price">{formatPrice(placeCost(place, props.seasonMode))}</strong></div>
          <p className="detail-summary">{place.summary}</p>
          <div className="detail-actions">
            <PlaceActions {...props} place={place} />
            <button className="quiet-button" onClick={() => props.onLocate(place)}><MapPin size={15} />在地图定位</button>
            {isCustom && <>
              <button className="quiet-button" onClick={props.onEdit}><Pencil size={15} />编辑</button>
              <button className="quiet-button custom-delete" onClick={props.onDelete}><Trash2 size={15} />删除</button>
            </>}
          </div>
        </div>
        {food ? <FoodGuide place={place} /> : <AttractionGuide place={place} seasonMode={props.seasonMode} />}
        {!food && <Related {...props} title="逛完吃什么" places={related('food', place.nearbyFoodIds)} />}
        <Related {...props} title={food ? '吃完顺路逛' : '顺路一起逛'}
          places={related('attraction', food ? place.relatedAttractionIds : place.nearbyAttractionIds)} />
        <section className="detail-block">
          <h3>我的私人笔记</h3>
          <textarea aria-label="我的私人笔记" rows={4} maxLength={10000} placeholder="记下下次想带谁来，或哪家店值得回访"
            value={progress.notesById[place.id] ?? ''} onChange={event => props.onNote(place.id, event.target.value)} />
          <small>输入时保存在此浏览器，可随个人备份带走。</small>
        </section>
      </div>
    </div>
  </aside>
}

