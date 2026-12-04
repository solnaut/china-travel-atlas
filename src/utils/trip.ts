import type { CuratedRoute, Place, SavedTrip } from '../types/atlas'

export const formatPrice = (value: number) => value === 0 ? '免费' : '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const yuan = (value: number) => '¥' + value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const requiredExtras = (place: Extract<Place, { type: 'attraction' }>) =>
  place.pricing.extraCosts.filter(extra => extra.required).reduce((sum, extra) => sum + extra.price, 0)
export const placeCost = (place: Place) =>
  place.type === 'attraction' ? place.pricing.ticketPeak + requiredExtras(place) : place.avgPrice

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
  let attractionCount = 0
  let foodCount = 0
  let attractionTotal = 0
  let foodTotal = 0
  let hours = 0
  for (const { placeId } of trip.stops) {
    const place = places.get(placeId)
    if (!place) continue
    if (place.type === 'attraction') {
      attractionCount++
      attractionTotal += placeCost(place)
      hours += place.guide.durationHours || 2
    } else {
      foodCount++
      foodTotal += place.avgPrice
      hours += 1
    }
  }
  return {
    attractionCount, foodCount, attractionTotal, foodTotal,
    total: attractionTotal + foodTotal, suggestedDays: Math.ceil(hours / 8),
  }
}

export function stopCostDetails(place: Place) {
  if (place.type === 'food') {
    return '人均 ' + yuan(place.avgPrice) + '（参考区间 ' + yuan(place.pricePerPerson[0]) + '–' + yuan(place.pricePerPerson[1]) + '）'
  }
  const { ticketPeak, ticketOffPeak } = place.pricing
  return '旺季门票 ' + yuan(ticketPeak) + ' · 淡季门票 ' + yuan(ticketOffPeak) +
    ' · 必花附加 ' + yuan(requiredExtras(place)) + ' · 旺季估算 ' + yuan(placeCost(place))
}

export const practicalSteps = (place: Place) => place.type === 'attraction' ? place.guide.routeSteps : place.howToOrder
export const pitfalls = (place: Place) => place.type === 'attraction' ? place.guide.avoidPitfalls : place.avoidPitfalls

export function markdownTrip(trip: SavedTrip, places: ReadonlyMap<string, Place>) {
  const summary = tripSummary(trip, places)
  const lines = ['# ' + trip.name, '', '每人参考预算 · 旺季门票及必花附加费 + 餐饮，不含住宿与城市间交通。', '',
    '## 总账单', '', '- 景点 ' + summary.attractionCount + ' 处 · ' + yuan(summary.attractionTotal),
    '- 美食 ' + summary.foodCount + ' 站 · ' + yuan(summary.foodTotal),
    '- 合计 ' + yuan(summary.total) + ' · 建议 ' + summary.suggestedDays + ' 天', '']
  for (const day of tripDays(trip)) {
    lines.push('## Day ' + day, '')
    const stops = trip.stops.filter(stop => stop.day === day)
    if (!stops.length) lines.push('当天还没有安排。', '')
    stops.forEach((stop, index) => {
      const place = places.get(stop.placeId)
      if (!place) return
      lines.push('### ' + (index + 1) + '. ' + place.name + ' · ' + place.city, '', '- ' + stopCostDetails(place))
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
  const url = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[<>:"/\\|?*]/g, '-')
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

