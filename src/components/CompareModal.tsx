import { ArrowUpRight, Plus, X } from 'lucide-react'
import type { AtlasProgress, Place, SeasonMode } from '../types/atlas'
import { provinceByName } from '../utils/filter'
import { nearbyPlaces } from '../utils/geo'
import { pitfalls, placeCost, requiredExtras, seasonLabel, yuan } from '../utils/trip'
import { ArtworkCover } from './ArtworkCover'
import { AtlasDialog } from './AtlasDialog'

interface Props {
  places: Place[]
  allPlaces: Place[]
  progress: AtlasProgress
  seasonMode: SeasonMode
  tripIds: ReadonlySet<string>
  onClose(): void
  onOpen(place: Place): void
  onTrip(place: Place): void
  onRemove(place: Place): void
}

export function CompareModal({ places, allPlaces, progress, seasonMode, tripIds, onClose, onOpen, onTrip, onRemove }: Props) {
  const rows = places.map(place => {
    const food = place.type === 'food'
    const nearby = nearbyPlaces(place, allPlaces)
    const sightIds = new Set(food ? place.relatedAttractionIds : place.nearbyAttractionIds)
    const foodIds = new Set(food ? [] : place.nearbyFoodIds)
    nearby.forEach(({ place: item }) => (item.type === 'food' ? foodIds : sightIds).add(item.id))
    const seasons = food ? provinceByName.get(place.province)?.bestSeasons : place.bestSeasons
    return [
      { label: '类别', text: (food ? '美食' : '景点') + ' · ' + place.category },
      { label: food ? '人均参考' : seasonLabel(seasonMode) + '预估', text: yuan(placeCost(place, seasonMode)),
        details: food ? [] : [
          seasonMode === 'offPeak' ? '旺季门票 ' + yuan(place.pricing.ticketPeak) : '淡季门票 ' + yuan(place.pricing.ticketOffPeak),
          '必花附加 ' + yuan(requiredExtras(place)),
        ] },
      { label: food ? '辣度与风味' : '抢票难度',
        text: food ? [['不辣', '微辣', '中辣', '重辣'][place.spicyLevel], ...place.flavors].join(' · ') : place.pricing.bookingDifficulty },
      { label: food ? '觅食时段' : '推荐耗时与体力',
        text: food ? place.bestTimes.join('、') || '待补充' : (place.guide.duration || '待补充') + ' · 体力 ' + place.guide.physicalLevel },
      { label: food ? '当地旅行季节' : '最佳季节', text: seasons?.join('、') || '待补充' },
      { label: '编辑评分', text: !food && place.rating > 0 ? '★ ' + place.rating.toFixed(1) : '—' },
      { label: '周边景食', text: sightIds.size + ' 景点 · ' + foodIds.size + ' 美食' },
      { label: '避坑要点', text: pitfalls(place).slice(0, 2).join('；') || '暂无记录' },
    ]
  })
  return <AtlasDialog title="目的地对比" className="compare-dialog" onClose={onClose}>
    {places.length === 1 && <p className="compare-hint">已选 1 处，可以回到探索再选 1–2 处。</p>}
    <table className="compare-table" aria-label="目的地指标">
      <thead><tr>{places.map(place => <th key={place.id} scope="col">
        <ArtworkCover {...place} mode={progress.coverMode} imageUrl={progress.customImagesById[place.id]} />
        <strong>{place.name}</strong><small>{place.province} · {place.city}</small>
      </th>)}</tr></thead>
      <tbody>{rows[0].map(({ label }, index) => <tr key={label}>
        {rows.map((cells, column) => {
          const cell = cells[index]
          return <td key={places[column].id}><span className="compare-field">{cell.label}</span>
            <span>{cell.text}</span>{cell.details?.map(detail => <small key={detail}>{detail}</small>)}</td>
        })}
      </tr>)}</tbody>
      <tfoot><tr>{places.map(place => <td key={place.id}><div className="compare-buttons">
        <button type="button" className="quiet-button" onClick={() => onOpen(place)}><ArrowUpRight size={14} />查看详情</button>
        <button type="button" className="quiet-button" disabled={tripIds.has(place.id)} onClick={() => onTrip(place)}>
          <Plus size={14} />{tripIds.has(place.id) ? '已加行程' : '行程'}</button>
        <button type="button" className="quiet-button" onClick={() => onRemove(place)}><X size={14} />移出对比</button>
      </div></td>)}</tr></tfoot>
    </table>
  </AtlasDialog>
}
