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

export const scheduleNotice = '按图鉴停留时长估算，不含交通和排队。票价仅供参考，开放时间和预约政策请核对官方公告。'

// Use civil dates, not elapsed local hours: DST or the device time zone must not move Day 1.
function calendarDate(start: string | undefined, day: number) {
  if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start) || start.startsWith('0000')) return ''
  const date = new Date(start + 'T00:00:00Z')
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== start) return ''
  date.setUTCDate(date.getUTCDate() + day - 1)
  return date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : ''
}

function clock(minutes: number) {
  const days = Math.floor(minutes / 1440)
  const prefix = days === 0 ? '' : days === 1 ? '次日 ' : days + ' 天后 '
  return prefix + [Math.floor(minutes / 60) % 24, minutes % 60].map(n => String(n).padStart(2, '0')).join(':')
}

function timingGap(at: number | undefined, earliest: number | undefined, uncertain: boolean) {
  if (at === undefined || earliest === undefined) return { gap: null, status: 'none', message: '' }
  const gap = at - earliest
  if (uncertain) {
    // Even with an unknown meal duration, a stop before the last known finish is already too early.
    if (gap < 0) return { gap: null, status: 'conflict', message: '时间冲突至少 ' + -gap + ' 分钟 · 前序安排待确认' }
    return { gap: null, status: 'unknown', message: '前序时长或时刻待确认，暂不计算余量' }
  }
  if (gap < 0) return { gap, status: 'conflict', message: '时间冲突 ' + -gap + ' 分钟 · 前序最早 ' + clock(earliest) + ' 结束' }
  if (gap === 0) return { gap, status: 'tight', message: '没有预留转场时间' }
  return { gap, status: 'buffer', message: '余量 ' + gap + ' 分钟 · 需另计交通和排队' }
}

function dayTimeline(stops: TripStop[], places: ReadonlyMap<string, Place>) {
  let earliest: number | undefined
  let uncertain = false
  return stops.map(stop => {
    const place = places.get(stop.placeId)
    // The daily pacing heuristic uses defaults for meals and custom stops. They are not reliable appointment lengths.
    const duration = place?.type === 'attraction' && place.guide.durationHours > 0
      ? Math.round(place.guide.durationHours * 60) : 0
    const raw = stop.scheduledTime || ''
    const start = /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : ''
    const invalid = !!raw && !start
    const at = start ? Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) : undefined
    const { gap, status, message } = timingGap(at, earliest, uncertain)
    // Preserve delays and known durations. A later appointment can anchor a fresh segment.
    if (at !== undefined && (earliest === undefined || at > earliest)) {
      earliest = at
      uncertain = false
    }
    if (earliest !== undefined) {
      if (!duration || invalid) uncertain = true
      earliest += duration
    }
    const until = start && !uncertain && earliest !== undefined ? clock(earliest) : ''
    const detail = invalid ? '原时刻无法识别，请重新设置' : !duration ? '停留时长待确认'
      : until ? '最早约 ' + until + ' 结束' : ''
    const line = start || invalid ? [start && '计划 ' + start, detail, message].filter(Boolean).join(' · ') : ''
    return { stop, start, until, gap, status, detail, message, line }
  })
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
    const stops = trip.stops.filter(stop => stop.day === day)
    for (const stop of stops) {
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
    const date = calendarDate(trip.startDate, day)
    const title = 'Day ' + day + (date ? ' · ' + date : '')
    const timeline = dayTimeline(stops, places)
    const conflicts = timeline.filter(item => item.status === 'conflict').length
    return { day, date, title, timeline, conflicts, hours, pace, distanceKm, maxJumpKm, hasLongJump: maxJumpKm > 180 } as const
  })
  const perPersonTotal = attractionTotal + foodTotal
  return {
    attractionCount, foodCount, attractionTotal, foodTotal, seasonMode, travelers, dayMetrics,
    notice: trip.startDate || trip.stops.some(stop => stop.scheduledTime) ? scheduleNotice : '',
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

// Build a local, single-day handout from an allowlist. Never reuse the full export or its private notes.
export function dayShareText(trip: SavedTrip, places: ReadonlyMap<string, Place>, number: number) {
  const { dayMetrics, seasonMode } = tripSummary(trip, places)
  const day = dayMetrics.find(item => item.day === number)
  if (!day) return ''
  const lines = ['山河寻味 · ' + day.title, '']
  let total = 0
  for (const { stop, start, detail, message } of day.timeline) {
    const place = places.get(stop.placeId)
    if (!place) continue
    const cost = placeCost(place, seasonMode)
    total += cost
    const name = (place.name + ' · ' + place.city).replace(/\s+/g, ' ')
    lines.push((start || '未定时') + '  ' + name + ' · ' + yuan(cost) + '/人')
    if (detail || message) lines.push('  ' + [detail, message].filter(Boolean).join(' · '))
    lines.push('')
  }
  lines.push(seasonLabel(seasonMode) + '人均参考 ' + yuan(total) + '（门票、必花附加费和餐饮）', scheduleNotice)
  return lines.join('\n')
}

export function markdownTrip(trip: SavedTrip, places: ReadonlyMap<string, Place>) {
  const summary = tripSummary(trip, places)
  const lines = ['# ' + trip.name, '', seasonLabel(summary.seasonMode) + ' · ' + summary.travelers + ' 人',
    '参考预算包含门票、必花附加费和餐饮，不含住宿与城市间交通。', '',
    '## 总账单', '', '- 景点 ' + summary.attractionCount + ' 处 · ' + yuan(summary.attractionTotal),
    '- 美食 ' + summary.foodCount + ' 站 · ' + yuan(summary.foodTotal),
    '- 人均合计 ' + yuan(summary.perPersonTotal) + ' · 同行总计 ' + yuan(summary.groupTotal) + ' · 建议 ' + summary.suggestedDays + ' 天', '']
  if (summary.notice) lines.push(summary.notice, '')
  for (const { title, timeline, hours, pace, distanceKm, hasLongJump } of summary.dayMetrics) {
    lines.push('## ' + title, '')
    lines.push(hours + ' 小时 · ' + pace + ' · 站间直线 ' + Math.round(distanceKm) + ' km' +
      (hasLongJump ? ' · 含跨城移动' : ''), '')
    if (!timeline.length) lines.push('当天还没有安排。', '')
    timeline.forEach(({ stop, line }, index) => {
      const place = places.get(stop.placeId)
      if (!place) return
      lines.push('### ' + (index + 1) + '. ' + place.name + ' · ' + place.city, '', '- ' + stopCostDetails(place, summary.seasonMode))
      if (place.type === 'attraction') {
        for (const extra of place.pricing.extraCosts) {
          lines.push('  - ' + extra.name + ' ' + yuan(extra.price) + '（' + (extra.required ? '必花' : '可选') + '）')
        }
      }
      if (line) lines.push('- ' + line)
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

