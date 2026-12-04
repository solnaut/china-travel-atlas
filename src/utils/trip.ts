import type { CuratedRoute, Place, SavedTrip, SeasonMode, TripStop } from '../types/atlas'
import { haversine } from './geo'

export const formatPrice = (value: number) => value === 0 ? '免费' : '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const yuan = (value: number) => '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const requiredExtras = (place: Extract<Place, { type: 'attraction' }>) =>
  place.pricing.extraCosts.filter(extra => extra.required).reduce((sum, extra) => sum + extra.price, 0)
export const seasonLabel = (mode: SeasonMode) => mode === 'offPeak' ? '淡季' : '旺季'
export const placeCost = (place: Place, seasonMode: SeasonMode = 'peak') =>
  place.type === 'attraction'
    ? (seasonMode === 'offPeak' ? place.pricing.ticketOffPeak : place.pricing.ticketPeak) + requiredExtras(place)
    : place.avgPrice

export function newTrip(name = '我的逛吃计划', id: string = crypto.randomUUID()): SavedTrip {
  const now = new Date().toISOString()
  return { id, name, days: 1, stops: [], customPlaces: [], createdAt: now, updatedAt: now }
}

export function cloneRoute(route: CuratedRoute): SavedTrip {
  return {
    ...newTrip(route.title), days: route.days,
    stops: route.stops.map(stop => ({ ...stop, id: crypto.randomUUID(), placeId: stop.id })),
  }
}

export function tripDays(trip: SavedTrip) {
  return Array.from({ length: trip.days }, (_, index) => index + 1)
}

export function tripSummary(trip: SavedTrip, places: ReadonlyMap<string, Place>) {
  const seasonMode = trip.seasonMode ?? 'peak'
  const travelers = trip.travelers ?? 1
  let attractionCount = 0
  let foodCount = 0
  let attractionTotal = 0
  let foodTotal = 0
  const dayMetrics = tripDays(trip).map(day => {
    let hours = 0
    let distanceKm = 0
    let maxJumpKm = 0
    let previous: Place | undefined
    for (const stop of trip.stops) {
      if (stop.day !== day) continue
      const place = places.get(stop.placeId)
      if (!place) continue
      hours += stopHours(place)
      if (place.type === 'attraction') {
        attractionCount++
        attractionTotal += placeCost(place, seasonMode)
      } else {
        foodCount++
        foodTotal += place.avgPrice
      }
      if (previous) {
        const km = haversine(previous.coords, place.coords)
        distanceKm += km
        maxJumpKm = Math.max(maxJumpKm, km)
      }
      previous = place
    }
    const pace = hours <= 5 ? '轻松' : hours <= 8.5 ? '适中' : '偏紧凑'
    return { day, hours, pace, distanceKm, maxJumpKm, hasLongJump: maxJumpKm > 180 } as const
  })
  const perPersonTotal = attractionTotal + foodTotal
  return {
    attractionCount, foodCount, attractionTotal, foodTotal, seasonMode, travelers, dayMetrics,
    total: perPersonTotal, perPersonTotal, groupTotal: perPersonTotal * travelers,
    suggestedDays: Math.ceil(dayMetrics.reduce((sum, day) => sum + day.hours, 0) / 8),
  }
}

const stopHours = (place: Place) => place.type === 'attraction' ? place.guide.durationHours || 2 : 1

export function autoSplitTripDays(stops: readonly TripStop[], places: ReadonlyMap<string, Place>, targetHoursPerDay = 8) {
  const ordered = [...stops].sort((a, b) => a.day - b.day)
  const target = Number.isFinite(targetHoursPerDay) && targetHoursPerDay > 0 ? targetHoursPerDay : 8
  let day = 1
  let hours = 0
  const split = ordered.map(stop => {
    const place = places.get(stop.placeId)
    const duration = place ? stopHours(place) : 1
    if (hours > 0 && hours + duration > target && day < 99) {
      day++
      hours = 0
    }
    hours += duration
    return { ...stop, day }
  })
  return { stops: split, days: day }
}

export function stopCostDetails(place: Place, seasonMode: SeasonMode = 'peak') {
  if (place.type === 'food') {
    return '人均 ' + yuan(place.avgPrice) + '（参考区间 ' + yuan(place.pricePerPerson[0]) + '–' + yuan(place.pricePerPerson[1]) + '）'
  }
  const { ticketPeak, ticketOffPeak } = place.pricing
  return '旺季门票 ' + yuan(ticketPeak) + ' · 淡季门票 ' + yuan(ticketOffPeak) +
    ' · 必花附加 ' + yuan(requiredExtras(place)) + ' · ' + seasonLabel(seasonMode) + '估算 ' + yuan(placeCost(place, seasonMode))
}

export const practicalSteps = (place: Place) => place.type === 'attraction' ? place.guide.routeSteps : place.howToOrder
export const pitfalls = (place: Place) => place.type === 'attraction' ? place.guide.avoidPitfalls : place.avoidPitfalls

export function markdownTrip(trip: SavedTrip, places: ReadonlyMap<string, Place>) {
  const summary = tripSummary(trip, places)
  const lines = ['# ' + trip.name, '', seasonLabel(summary.seasonMode) + ' · ' + summary.travelers + ' 人',
    '参考预算包含门票、必花附加费和餐饮，不含住宿与城市间交通。', '',
    '## 总账单', '', '- 景点 ' + summary.attractionCount + ' 处 · ' + yuan(summary.attractionTotal),
    '- 美食 ' + summary.foodCount + ' 站 · ' + yuan(summary.foodTotal),
    '- 人均合计 ' + yuan(summary.perPersonTotal) + ' · 同行总计 ' + yuan(summary.groupTotal) + ' · 建议 ' + summary.suggestedDays + ' 天', '']
  for (const { day, hours, pace, distanceKm, hasLongJump } of summary.dayMetrics) {
    lines.push('## Day ' + day, '')
    lines.push(hours + ' 小时 · ' + pace + ' · 站间直线 ' + Math.round(distanceKm) + ' km' +
      (hasLongJump ? ' · 含跨城移动' : ''), '')
    const stops = trip.stops.filter(stop => stop.day === day)
    if (!stops.length) lines.push('当天还没有安排。', '')
    stops.forEach((stop, index) => {
      const place = places.get(stop.placeId)
      if (!place) return
      lines.push('### ' + (index + 1) + '. ' + place.name + ' · ' + place.city, '', '- ' + stopCostDetails(place, summary.seasonMode))
      if (place.type === 'attraction') {
        for (const extra of place.pricing.extraCosts) {
          lines.push('  - ' + extra.name + ' ' + yuan(extra.price) + '（' + (extra.required ? '必花' : '可选') + '）')
        }
      }
      if (stop.note) lines.push('- 备忘：' + stop.note)
      const steps = practicalSteps(place)
      if (steps.length) lines.push('- ' + (place.type === 'attraction' ? '游玩动线：' : '点单口诀：') + steps.join(' → '))
      const warnings = pitfalls(place)
      if (warnings.length) lines.push('- 避坑：' + warnings.join('；'))
      lines.push('')
    })
  }
  return lines.join('\n')
}

export function downloadText(content: string, name: string, mime: string) {
  downloadBlob(new Blob([content], { type: mime + ';charset=utf-8' }), name)
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[<>:"/\\|?*]/g, '-')
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

