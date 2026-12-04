import { describe, expect, it } from 'vitest'
import type { Coordinates, Place, TripStop } from '../types/atlas'
import { defaultPlaces } from '../utils/filter'
import { haversine, nearbyPlaces, optimizeTrip } from '../utils/geo'
import { autoSplitTripDays, markdownTrip, newTrip, tripSummary } from '../utils/trip'
import { posterSize, wrapPosterText } from '../utils/poster'

const places = new Map(defaultPlaces.map(place => [place.id, place]))
const base = places.get('bj-palace')!
const stop = (placeId: string, day = 1, note = ''): TripStop => ({
  id: placeId + '-' + day, type: places.get(placeId)?.type ?? 'attraction', placeId, day, note,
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
    const result = optimizeTrip([stop('0'), stop('1', 1, '保留备忘'), stop('2'), stop('3'), stop('4', 2)], index)
    expect(result.stops.map(item => item.placeId)).toEqual(['0', '2', '3', '1', '4'])
    expect(result.afterKm).toBeLessThan(result.beforeKm)
    expect(result.stops.find(item => item.placeId === '1')?.note).toBe('保留备忘')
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
    const stops = [stop('0'), stop('1', 1, '保留'), stop('2'), stop('3')]
    const result = autoSplitTripDays(stops, index)
    expect(result).toEqual({ days: 3, stops: stops.map((item, i) => ({ ...item, day: [1, 1, 2, 3][i] })) })
    expect(autoSplitTripDays([], index)).toEqual({ stops: [], days: 1 })
  })
  it('长图使用 2 倍像素尺寸并保留中文、表情和手动换行', () => {
    expect(posterSize(873)).toEqual({ width: 960, height: 1746 })
    expect(wrapPosterText('中文路线\n🍜继续', 3, text => [...text].length)).toEqual(['中文路', '线', '🍜继续'])
  })
})

