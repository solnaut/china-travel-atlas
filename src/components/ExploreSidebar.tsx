import { useEffect, useRef, useState } from 'react'
import { Compass, MapPin, Mountain, SlidersHorizontal, Utensils, X } from 'lucide-react'
import { provinces } from '../data'
import type { Place, SeasonMode } from '../types/atlas'
import { seasons, visited } from '../utils/filter'
import type { Filters, Layer } from '../utils/filter'
import { formatPrice, placeCost, seasonLabel } from '../utils/trip'
import { ArtworkCover } from './ArtworkCover'
import { PlaceActions } from './PlaceActions'
import type { PlaceActionProps } from './PlaceActions'

const layers: { label: string; id: Layer }[] = [
  { label: '全部', id: 'all' }, { label: '景点', id: 'attraction' },
  { label: '美食', id: 'food' }, { label: '我的足迹', id: 'footprint' },
]

interface Props extends PlaceActionProps {
  filters: Filters
  seasonMode: SeasonMode
  places: Place[]
  allPlaces: Place[]
  selected: string
  hovered: string
  mapHover: string
  linked: boolean
  mobileOpen: boolean
  suspended?: boolean
  onMobileClose(): void
  onFilter(filters: Partial<Filters>): void
  onProvince(province: string): void
  onHover(id: string): void
  onOpen(place: Place): void
  onClear(): void
}

export function ExploreSidebar(props: Props) {
  const { filters, places, selected, hovered, allPlaces, onFilter } = props
  const [more, setMore] = useState(false)
  const [limit, setLimit] = useState(24)
  const list = useRef<HTMLDivElement>(null)
  const signature = JSON.stringify({ ...filters, bounds: undefined })
  useEffect(() => {
    setLimit(24)
    list.current?.scrollTo(0, 0)
  }, [signature])
  useEffect(() => {
    if (!hovered) return
    const index = places.findIndex(place => place.id === hovered)
    if (index >= limit) setLimit(index + 1)
  }, [hovered, limit, places])
  useEffect(() => {
    if (!props.mapHover || !list.current) return
    const scroller = list.current
    const card = [...scroller.querySelectorAll<HTMLElement>('[data-place-id]')]
      .find(item => item.dataset.placeId === props.mapHover)
    if (!card) return
    const top = card.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    const end = top + card.offsetHeight
    if (top < 0) scroller.scrollTop += top - 3
    else if (end > scroller.clientHeight) scroller.scrollTop += end - scroller.clientHeight + 3
  }, [props.mapHover, limit])
  const sights = places.filter(place => place.type === 'attraction').length
  const categories = [...new Set(allPlaces.filter(place => filters.layer === 'all' || filters.layer === 'footprint' ||
    place.type === filters.layer).map(place => place.category))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const flavors = [...new Set(allPlaces.flatMap(place => place.type === 'food' ? place.flavors : []))].sort((a, b) => a.localeCompare(b, 'zh-CN'))

  return <aside className={'explore-sidebar' + (props.mobileOpen ? ' is-mobile-open' : '')} inert={props.suspended} aria-label="探索景点与美食">
    <header className="explore-header">
      <div className="section-row">
        <h2><Compass size={19} /> 找风景，也找味道</h2>
        <button type="button" className="icon-button mobile-close" aria-label="关闭探索列表" onClick={props.onMobileClose}><X size={18} /></button>
      </div>
      <div className="layer-tabs" aria-label="探索图层">
        {layers.map(({ label, id }) => <button key={id} type="button" aria-pressed={filters.layer === id}
          onClick={() => onFilter({ layer: id, category: '', flavor: '', spicy: '' })}>{label}</button>)}
      </div>
      <div className="filter-row">
        <label className="sr-only" htmlFor="season-filter">季节</label>
        <select id="season-filter" value={filters.season} onChange={event => onFilter({ season: event.target.value as Filters['season'] })}>
          <option value="">四季皆可</option>
          {seasons.map(season => <option value={season} key={season}>{season}季</option>)}
        </select>
        <select aria-label="预算筛选" value={filters.budget} onChange={event => onFilter({ budget: event.target.value as Filters['budget'] })}>
          <option value="">不限预算</option><option value="0">免费</option><option value="50">¥50 内</option><option value="150">¥150 内</option>
        </select>
        <select aria-label="地点排序" value={filters.sort} onChange={event => onFilter({ sort: event.target.value as Filters['sort'] })}>
          <option value="recommended">综合推荐</option><option value="price">价格升序</option><option value="rating">评分降序</option>
        </select>
        <button className="icon-button" type="button" aria-label="更多筛选" aria-expanded={more}
          onClick={() => setMore(!more)}><SlidersHorizontal size={16} /></button>
      </div>
      {filters.province && <button type="button" className="chip province-filter" onClick={() => props.onProvince('')}>
        <MapPin size={13} />{filters.province}<X size={13} /><span className="sr-only">清除省份</span>
      </button>}
      {more && <div className="extra-filters">
        <select aria-label="省份筛选" value={filters.province} onChange={event => props.onProvince(event.target.value)}>
          <option value="">全国省份</option>
          {provinces.map(province => <option key={province.adcode} value={province.name}>{province.shortName}</option>)}
        </select>
        <select aria-label="地点类别" value={filters.category} onChange={event => onFilter({ category: event.target.value })}>
          <option value="">全部类别</option>{categories.map(category => <option key={category}>{category}</option>)}
        </select>
        <select aria-label="美食风味" value={filters.flavor} onChange={event => onFilter({ flavor: event.target.value })}>
          <option value="">全部风味</option>{flavors.map(flavor => <option key={flavor}>{flavor}</option>)}
        </select>
        <select aria-label="辣度" value={filters.spicy} onChange={event => onFilter({ spicy: event.target.value })}>
          <option value="">不限辣度</option>{['不辣', '微辣', '中辣', '重辣'].map((level, index) => <option value={index} key={level}>{level}</option>)}
        </select>
      </div>}
    </header>
    <div className="result-strip" aria-live="polite">
      <span>{props.linked ? '当前视野' : (filters.province || '当前区域')}共 <b>{sights}</b> 景 · <b>{places.length - sights}</b> 味 · {seasonLabel(props.seasonMode)}票价</span>
      {props.linked && <span className="live-dot">视野联动</span>}
    </div>
    <div className="place-list" ref={list}>
      {!places.length && <div className="empty-state"><Compass size={29} /><h3>这里暂时没有匹配地点</h3>
        <p>{filters.layer === 'footprint' ? '遇到喜欢的地点，点星标或打卡即可收进足迹。' : '可换个关键词，或放宽筛选条件。'}</p>
        <button type="button" className="quiet-button" onClick={props.onClear}>查看全国地点</button></div>}
      {places.slice(0, limit).map(place => {
        const Kind = place.type === 'attraction' ? Mountain : Utensils
        return <article key={place.id} data-place-id={place.id}
          className={'place-card ' + place.type + (hovered === place.id || selected === place.id ? ' is-highlighted' : '')}
          onPointerEnter={() => props.onHover(place.id)} onPointerLeave={() => props.onHover('')}>
          <button type="button" className="place-card-open" aria-label={'查看' + place.name + '详情'}
            onFocus={() => props.onHover(place.id)} onBlur={() => props.onHover('')} onClick={() => props.onOpen(place)}>
            <div className="card-photo">
              <ArtworkCover {...place} mode={props.progress.coverMode} imageUrl={props.progress.customImagesById[place.id]} />
              <span className="place-badge"><Kind size={13} />{place.type === 'attraction' ? '景点' : '美食'}</span>
              {visited(place, props.progress) && <span className="visit-stamp">{place.type === 'attraction' ? '去过' : '吃过'}</span>}
            </div>
            <div className="card-body">
              <small>{place.city} · {place.category}</small>
              <div className="section-row"><h3>{place.name}</h3><strong className="place-price">{formatPrice(placeCost(place, props.seasonMode))}</strong></div>
              <p>{place.summary}</p>
              <div className="chips">
                {place.type === 'attraction' && <>
                  {place.rating > 0 && <span className="tag place-rating" title="编辑评分">★ {place.rating.toFixed(1)}</span>}
                  <span className="tag">最佳季节 · {place.bestSeasons.join('、')}</span>
                </>}
                {place.tags.slice(0, 2).map(tag => <span className="tag" key={tag}>{tag}</span>)}
              </div>
            </div>
          </button>
          <PlaceActions {...props} place={place} compact />
        </article>
      })}
      {limit < places.length && <button className="quiet-button load-more" onClick={() => setLimit(limit + 24)}>查看更多地点 · 还有 {places.length - limit} 处</button>}
    </div>
  </aside>
}

