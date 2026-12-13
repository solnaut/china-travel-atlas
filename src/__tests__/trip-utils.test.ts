import { describe, expect, it } from 'vitest'
import type { Coordinates, Place, TripStop } from '../types/atlas'
import { defaultPlaces } from '../utils/filter'
import { haversine, nearbyPlaces, optimizeTrip } from '../utils/geo'
import { autoSplitTripDays, dayShareText, markdownTrip, newTrip, tripSummary } from '../utils/trip'
import { posterSize, wrapPosterText } from '../utils/poster'

const places = new Map(defaultPlaces.map(place => [place.id, place]))
const base = places.get('bj-palace')!
const stop = (placeId: string, day = 1, note = ''): TripStop => ({
  id: placeId + '-' + day, type: places.get(placeId)?.type ?? 'attraction', placeId, day, note,
})

describe('按日核对计划时刻', () => {
  const timed = (id: string, scheduledTime: string, day = 1) => ({ ...stop(id, day), scheduledTime })
  const plan = (stops: TripStop[], startDate?: string) => ({ ...newTrip(), days: 2, stops, startDate })

  it('按本地日历跨年、跨闰日，不强求旧备份符合日期格式', () => {
    const labels = (start?: string) => tripSummary(plan([], start), places).dayMetrics.map(day => day.title)
    expect(labels('2027-12-31')).toEqual(['Day 1 · 2027-12-31', 'Day 2 · 2028-01-01'])
    expect(labels('2028-02-28')[1]).toBe('Day 2 · 2028-02-29')
    for (const raw of [undefined, '', '2027-02-29', '原来的日期', '2027-00-00']) {
      expect(labels(raw)).toEqual(['Day 1', 'Day 2'])
    }
  })

  it('只比较同日计划，冲突、零转场和可用余量随输入变化', () => {
    const at = (time: string) => tripSummary(plan([timed('bj-palace', '09:00'), timed('bj-jingshan', time)]), places).dayMetrics[0]
    expect(at('12:30')).toMatchObject({ conflicts: 1, timeline: [
      { start: '09:00', until: '13:00' }, { gap: -30, status: 'conflict', until: '14:00' },
    ] })
    expect(at('13:00').timeline[1]).toMatchObject({ gap: 0, status: 'tight' })
    expect(at('13:30').timeline[1]).toMatchObject({ gap: 30, status: 'buffer' })
    expect(at('').timeline[1]).toMatchObject({ start: '', gap: null })
  })

  it('中间未定时的景点仍需停留，前序延误也会传递，不改站序或计划', () => {
    const trip = plan([timed('bj-palace', '09:00'), stop('bj-jingshan'), timed('bj-temple', '13:30'), timed('bj-summer', '16:45')])
    const original = JSON.stringify(trip)
    const day = tripSummary(trip, places).dayMetrics[0]
    expect(day.timeline[2]).toMatchObject({ gap: -30, until: '17:00' })
    expect(day.timeline[3]).toMatchObject({ gap: -15, status: 'conflict' })
    expect(JSON.stringify(trip)).toBe(original)
  })

  it('餐饮、无图鉴时长、未知地点与格式异常的时刻不产生虚假的空档', () => {
    const custom = { ...base as Extract<Place, { type: 'attraction' }>, id: 'custom',
      guide: { ...(base as Extract<Place, { type: 'attraction' }>).guide, durationHours: 0 } }
    const index = new Map(places).set(custom.id, custom)
    for (const middle of [stop('bj-duck'), stop('custom'), stop('missing'), timed('bj-summer', '25:90')]) {
      const day = tripSummary(plan([timed('bj-palace', '09:00'), middle, timed('bj-jingshan', '18:00')]), index).dayMetrics[0]
      expect(day.timeline[2]).toMatchObject({ status: 'unknown', gap: null })
      expect(day.conflicts).toBe(0)
    }
  })

  it('餐饮时长未知时仍标出必然冲突，只提示已知下限，不给出虚假的结束时间', () => {
    const trip = plan([timed('bj-palace', '09:00'), stop('bj-duck'), timed('bj-jingshan', '12:30'), timed('bj-summer', '13:45')])
    const day = tripSummary(trip, places).dayMetrics[0]
    expect(day.conflicts).toBe(2)
    expect(day.timeline[2]).toMatchObject({ status: 'conflict', gap: null, until: '' })
    expect(day.timeline[2].message).toContain('至少 30 分钟')
    expect(day.timeline[3].message).toContain('至少 15 分钟')
  })

  it('单日文本只公开当天地点、计划和参考预算，不导出行程名、备注、其他日期', () => {
    const trip = { ...plan([{ ...timed('bj-palace', '09:00'), note: '自己的备忘' },
      timed('bj-temple', '10:00', 2)], '2028-02-28'), name: '私人标题', seasonMode: 'offPeak' as const }
    const share = dayShareText(trip, places, 1)
    expect(share).toContain('2028-02-28')
    expect(share).toContain('09:00  故宫博物院')
    expect(share).toContain('淡季人均参考 ¥40')
    expect(share).not.toMatch(/自己的备忘|私人标题|天坛公园|10:00|2028-02-29/)
    expect(dayShareText(trip, places, 3)).toBe('')
  })

  it('过午夜明确标出次日；次日的第一个时刻不继承前一天游览时长', () => {
    const days = tripSummary(plan([timed('bj-palace', '22:00'), timed('bj-temple', '08:00', 2)]), places).dayMetrics
    expect(days[0].timeline[0]).toMatchObject({ until: '次日 02:00' })
    expect(days[1].timeline[0]).toMatchObject({ start: '08:00', until: '11:00', gap: null })
  })

  it('完整攻略保留备忘和日期时刻，明确冲突与估算边界；旧行程仍用原来标题', () => {
    const trip = plan([{ ...timed('bj-palace', '09:00'), note: '自用备忘' }, timed('bj-jingshan', '12:30')], '2027-12-31')
    const full = markdownTrip(trip, places)
    for (const text of ['## Day 1 · 2027-12-31', '## Day 2 · 2028-01-01', '09:00', '13:00', '时间冲突 30 分钟',
      '自用备忘', '不含交通和排队']) expect(full).toContain(text)
    const legacy = markdownTrip({ ...newTrip(), stops: [stop('bj-palace')] }, places)
    expect(legacy).toContain('## Day 1\n')
    expect(legacy).not.toMatch(/计划时刻|时间冲突|Invalid Date|NaN/)
  })
})

describe('地理计算与行程', () => {
  it('按球面距离计算，支持重合点及跨日期变更线', () => {
    expect(haversine([0, 0], [1, 0])).toBeCloseTo(111.19, 1)
    expect(haversine([116.4, 39.9], [121.47, 31.23])).toBeCloseTo(1067, -1)
    expect(haversine([12, 57], [12, 57])).toBe(0)
    expect(haversine([179, 0], [-179, 0])).toBeCloseTo(222.39, 1)
  })

  it('保留出发站，顺路调整且不会增加总里程', () => {
    const coordinates: Coordinates[] = [[100, 30], [103, 30], [101, 30], [102, 30], [104, 30]]
    const index = new Map<string, Place>(coordinates.map((coords, i) => [String(i), { ...base, id: String(i), coords }]))
    const result = optimizeTrip([stop('0'), { ...stop('1', 1, '保留备忘'), scheduledTime: '11:15' }, stop('2'), stop('3'), stop('4', 2)], index)
    expect(result.stops.map(item => item.placeId)).toEqual(['0', '2', '3', '1', '4'])
    expect(result.afterKm).toBeLessThan(result.beforeKm)
    expect(result.stops.find(item => item.placeId === '1')).toMatchObject({ note: '保留备忘', scheduledTime: '11:15' })
    const alreadySorted = optimizeTrip(result.stops, index)
    expect(alreadySorted.afterKm).toBe(alreadySorted.beforeKm)
  })

  it('整段优化保留每天站数，可改变跨日顺序', () => {
    const coordinates: Coordinates[] = [[100, 30], [105, 30], [101, 30], [104, 30]]
    const index = new Map<string, Place>(coordinates.map((coords, i) => [String(i), { ...base, id: String(i), coords }]))
    const result = optimizeTrip([stop('0'), stop('1'), stop('2', 2), stop('3', 2)], index, false)
    expect(result.stops.map(item => [item.placeId, item.day])).toEqual([['0', 1], ['2', 1], ['3', 2], ['1', 2]])
    expect(result.afterKm).toBeLessThan(result.beforeKm)
  })

  it('周边检索按里程递增，排除地点本身', () => {
    const nearby = nearbyPlaces(base, defaultPlaces, 20)
    expect(nearby.length).toBeGreaterThan(1)
    expect(nearby.every(({ place, km }) => place.id !== base.id && km <= 20)).toBe(true)
    expect(nearby.map(item => item.km)).toEqual(nearby.map(item => item.km).sort((a, b) => a - b))
  })

  it('分开拆算旺季门票、必花附加和平均餐饮费用', () => {
    const attraction: Place = {
      ...base as Extract<Place, { type: 'attraction' }>,
      pricing: {
        ...(base as Extract<Place, { type: 'attraction' }>).pricing,
        ticketPeak: 90, ticketOffPeak: 50, estimatedTotal: 170,
        extraCosts: [{ name: '必乘景交', price: 30, required: true }, { name: '可选栈道', price: 50, required: false }],
      },
    }
    const meal = places.get('bj-duck') as Extract<Place, { type: 'food' }>
    const index = new Map<string, Place>([[attraction.id, attraction], [meal.id, meal]])
    const trip = { ...newTrip(), days: 2, stops: [stop(attraction.id), stop(meal.id, 2, '预订靠窗席')] }
    expect(tripSummary(trip, index)).toMatchObject({
      attractionCount: 1, foodCount: 1, attractionTotal: 120, foodTotal: meal.avgPrice, total: 120 + meal.avgPrice,
    })
    const winter = { ...trip, seasonMode: 'offPeak' as const, travelers: 3 }
    expect(tripSummary(winter, index)).toMatchObject({
      attractionTotal: 80, perPersonTotal: 80 + meal.avgPrice, groupTotal: 3 * (80 + meal.avgPrice),
      seasonMode: 'offPeak', travelers: 3,
    })
    expect(markdownTrip(winter, index)).toContain('淡季 · 3 人')
    const markdown = markdownTrip(trip, index)
    for (const item of ['## 总账单', '## Day 1', '## Day 2', '旺季门票 ¥90', '必乘景交 ¥30（必花）',
      '可选栈道 ¥50（可选）', '预订靠窗席', '游玩动线', '点单口诀', '避坑', '合计 ¥' + (120 + meal.avgPrice)]) {
      expect(markdown).toContain(item)
    }
  })
  it('按天累计耗时与相邻距离，并提示超过 180 公里的区段', () => {
    const makePlace = (id: string, durationHours: number, coords: Coordinates): Place =>
      ({ ...base as Extract<Place, { type: 'attraction' }>, id, coords,
        guide: { ...(base as Extract<Place, { type: 'attraction' }>).guide, durationHours } })
    const index = new Map([makePlace('a', 5, [100, 30]), makePlace('b', 3.5, [103, 30]), makePlace('c', 9, [104, 30])]
      .map(place => [place.id, place]))
    const summary = tripSummary({ ...newTrip(), days: 3, stops: [stop('a'), stop('b'), stop('c', 3)] }, index)
    expect(summary.dayMetrics).toMatchObject([
      { day: 1, hours: 8.5, pace: '适中', hasLongJump: true },
      { day: 2, hours: 0, pace: '轻松', distanceKm: 0, maxJumpKm: 0, hasLongJump: false },
      { day: 3, hours: 9, pace: '偏紧凑', hasLongJump: false },
    ])
    expect(summary.dayMetrics[0].distanceKm).toBeCloseTo(289, 0)
    expect(summary.dayMetrics[0].maxJumpKm).toBe(summary.dayMetrics[0].distanceKm)
  })
  it('智能分天保留站点次序与备忘，长站点单独成天', () => {
    const attraction = base as Extract<Place, { type: 'attraction' }>
    const index = new Map([4, 4, 9, 2].map((durationHours, i) => [String(i),
      { ...attraction, guide: { ...attraction.guide, durationHours } }]))
    const stops = [stop('0'), { ...stop('1', 1, '保留'), scheduledTime: '14:00' }, stop('2'), stop('3')]
    const result = autoSplitTripDays(stops, index)
    expect(result).toEqual({ days: 3, stops: stops.map((item, i) => ({ ...item, day: [1, 1, 2, 3][i] })) })
    expect(autoSplitTripDays([], index)).toEqual({ stops: [], days: 1 })
  })
  it('长图使用 2 倍像素尺寸并保留中文、表情和手动换行', () => {
    expect(posterSize(873)).toEqual({ width: 960, height: 1746 })
    expect(wrapPosterText('中文路线\n🍜继续', 3, text => [...text].length)).toEqual(['中文路', '线', '🍜继续'])
  })
})

