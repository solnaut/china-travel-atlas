import { Check, Columns3, Plus, Star, X } from 'lucide-react'
import type { AtlasProgress, Place } from '../types/atlas'
import { favorite, visited } from '../utils/filter'

export interface PlaceActionProps {
  progress: AtlasProgress
  tripIds: ReadonlySet<string>
  compareIds: readonly string[]
  onFavorite(place: Place): void
  onVisited(place: Place): void
  onTrip(place: Place): void
  onCompare(place: Place): void
}

export function PlaceActions({ place, compact, ...props }: PlaceActionProps & { place: Place; compact?: boolean }) {
  const food = place.type === 'food'
  const starred = favorite(place, props.progress)
  const done = visited(place, props.progress)
  const inTrip = props.tripIds.has(place.id)
  const star = food ? '想吃' : '想去'
  const visit = food ? '吃过' : '去过'
  const trip = inTrip ? '移出行程' : '加入行程'
  const outline = compact ? 'compact-button' : 'quiet-button'
  return <div className={'place-actions' + (compact ? ' is-compact' : '')}>
    <button type="button" className={outline} aria-label={star} aria-pressed={starred} onClick={() => props.onFavorite(place)}>
      <Star size={15} fill={starred ? 'currentColor' : 'none'} />{star}</button>
    <button type="button" className={outline + ' visit-button'} aria-label={visit} aria-pressed={done} onClick={() => props.onVisited(place)}>
      <Check size={15} />{visit}</button>
    <button type="button" className={outline} aria-label={trip} aria-pressed={inTrip} onClick={() => props.onTrip(place)}>
      {inTrip ? <X size={15} /> : <Plus size={15} />}{compact && !inTrip ? '行程' : trip}</button>
    <button type="button" className={outline} aria-pressed={props.compareIds.includes(place.id)} onClick={() => props.onCompare(place)}>
      <Columns3 size={15} />对比</button>
  </div>
}

