import { describe, expect, it } from 'vitest'
import type { Coordinates, Place, TripStop } from '../types/atlas'
import { defaultPlaces } from '../utils/filter'
import { haversine, nearbyPlaces, optimizeTrip } from '../utils/geo'
import { markdownTrip, newTrip, tripSummary } from '../utils/trip'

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
    const markdown = markdownTrip(trip, index)
    for (const item of ['## 总账单', '## Day 1', '## Day 2', '旺季门票 ¥90', '必乘景交 ¥30（必花）',
      '可选栈道 ¥50（可选）', '预订靠窗席', '游玩动线', '点单口诀', '避坑', '合计 ¥' + (120 + meal.avgPrice)]) {
      expect(markdown).toContain(item)
    }
  })
})

