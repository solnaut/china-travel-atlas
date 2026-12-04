import { useState } from 'react'
import { ArrowRight, Map, Mountain, Route, Utensils } from 'lucide-react'
import { curatedRoutes } from '../data'
import type { CuratedRoute, Place, Season } from '../types/atlas'
import { seasons } from '../utils/filter'
import { yuan } from '../utils/trip'
import { ArtworkCover } from './ArtworkCover'
import { AtlasDialog } from './AtlasDialog'

interface Props {
  places: ReadonlyMap<string, Place>
  coverMode: 'photo' | 'illustration'
  onPreview(route: CuratedRoute): void
  onImport(route: CuratedRoute): void
  onClose(): void
}

export function CuratedRoutesModal(props: Props) {
  const [season, setSeason] = useState<Season | ''>('')
  const [region, setRegion] = useState('')
  const routes = curatedRoutes.filter(route => (!region || route.region === region) && (!season || route.bestSeasons.includes(season)))
  return <AtlasDialog title="精选逛吃路线" className="routes-dialog" onClose={props.onClose}>
    <div className="section-row routes-filters">
      <p>{routes.length} / {curatedRoutes.length} 条路线 · 门票及餐饮预算参考</p>
      <div className="filter-row">
        <select aria-label="路线地区" value={region} onChange={event => setRegion(event.target.value)}>
          <option value="">全部地区</option>{[...new Set(curatedRoutes.map(route => route.region))].map(region => <option key={region}>{region}</option>)}
        </select>
        <select aria-label="路线季节" value={season} onChange={event => setSeason(event.target.value as Season | '')}>
          <option value="">四季路线</option>{seasons.map(season => <option key={season} value={season}>{season}季</option>)}
        </select>
      </div>
    </div>
    {!routes.length && <div className="empty-state"><Route size={28} /><p>这一季在该地区没有精选路线。</p></div>}
    <div className="route-library">{routes.map(route => {
      const cover = route.stops.map(stop => props.places.get(stop.id)).find(place => place?.type === 'attraction')
      return <article className="library-card" key={route.id}>
        {cover && <ArtworkCover {...cover} mode={props.coverMode} />}
        <div className="library-body">
          <div className="section-row"><small>{route.region} · {route.days} 天 · {route.bestSeasons.join(' / ')}</small>
            <strong>{yuan(route.estimatedBudget[0])}–{yuan(route.estimatedBudget[1])}</strong></div>
          <h3>{route.title}</h3><p>{route.subtitle}</p>
          <div className="chips">{route.styleTags.map(tag => <span className="tag" key={tag}>{tag}</span>)}</div>
          {Array.from({ length: route.days }, (_, index) => index + 1).map(day => <div className="route-day-preview" key={day}>
            <b>Day {day}</b><div>{route.stops.filter(stop => stop.day === day).map((stop, index) => <span key={stop.id}>
              {index > 0 && <ArrowRight size={11} />}
              {stop.type === 'attraction' ? <Mountain size={13} /> : <Utensils size={13} />}
              {props.places.get(stop.id)?.name}
            </span>)}</div>
          </div>)}
          <div className="library-actions">
            <button className="quiet-button" onClick={() => props.onPreview(route)}><Map size={15} />地图预览</button>
            <button className="primary-button" onClick={() => props.onImport(route)}><Route size={15} />导入行程</button>
          </div>
        </div>
      </article>
    })}</div>
  </AtlasDialog>
}

