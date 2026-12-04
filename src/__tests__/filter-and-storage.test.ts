import { describe, expect, it } from 'vitest'
import { curatedRoutes } from '../data'
import { defaultProgress, exportBackup, parseBackup } from '../store/useAtlasStore'
import type { CustomPlaceRecord, UserProgress } from '../types/atlas'
import { emptyFilters, defaultPlaces, filterPlaces, mergePlaces } from '../utils/filter'
import { cloneRoute } from '../utils/trip'

const custom: CustomPlaceRecord = {
  id: 'custom-zj-cake', name: '巷口糯米糍', type: 'food', province: '浙江省', city: '杭州市', coords: [120.15, 30.26],
  summary: '在河坊街找刚蒸好的糕点。', category: '糕点', illustrationKind: 'meal',
  price: 12, practicalTips: ['来份红糖味'], avoidPitfalls: ['卖完即止'],
}

describe('探索筛选', () => {
  const progress = defaultProgress()
  it('在名称、风味、地区、街区及关键词中搜索', () => {
    expect(filterPlaces(defaultPlaces, { ...emptyFilters, query: '重庆 火锅' }, progress)[0]?.id).toBe('cq-hotpot')
    expect(filterPlaces(defaultPlaces, { ...emptyFilters, query: '川西 高山' }, progress).length).toBeGreaterThan(0)
    expect(filterPlaces(defaultPlaces, { ...emptyFilters, query: '西湖' }, progress)[0]?.id).toBe('zj-westlake')
  })
  it('组合图层、预算、省份、季节、视野和个人足迹筛选', () => {
    const filters = { ...emptyFilters, layer: 'footprint' as const, province: '浙江省', season: '春' as const,
      budget: '0' as const, bounds: [120, 30, 120.4, 30.5] as [number, number, number, number] }
    expect(filterPlaces(defaultPlaces, filters, progress)).toEqual([])
    const marked = { ...progress, visitedAttractionIds: ['zj-westlake', 'bj-palace'] }
    expect(filterPlaces(defaultPlaces, filters, marked).map(place => place.id)).toEqual(['zj-westlake'])
  })
  it('把自定义美食并入地图、搜索和预算筛选，同时保留内置数据', () => {
    const merged = mergePlaces([custom])
    expect(merged).toHaveLength(defaultPlaces.length + 1)
    expect(filterPlaces(merged, { ...emptyFilters, query: '河坊街 糯米糍', province: '浙江省', budget: '50',
      layer: 'food', category: '糕点', spicy: '0', sort: 'price' }, progress)[0]).toMatchObject({
      id: custom.id, type: 'food', avgPrice: 12, coords: custom.coords, howToOrder: ['来份红糖味'],
    })
  })
})

describe('本地备份', () => {
  it('完整往返还原封面、照片、笔记、足迹和多份行程', () => {
    const route = cloneRoute(curatedRoutes[0])
    const base = defaultProgress()
    const progress = {
      ...base, theme: 'film' as const, coverMode: 'illustration' as const, customPlaces: [custom],
      favoriteFoodIds: [custom.id], notesById: { [custom.id]: '下次再来' },
      customImagesById: { [custom.id]: 'data:image/jpeg;base64,/9j/2Q==' },
      savedTrips: [...base.savedTrips, route], activeTripId: route.id,
    }
    expect(parseBackup(exportBackup(progress))).toEqual(progress)
  })
  it('升级旧 UserProgress 并迁移旧行程内的宝藏记录', () => {
    const base = defaultProgress()
    const [trip] = base.savedTrips
    const old: UserProgress = {
      theme: 'song', coverMode: 'photo', favoriteAttractionIds: [], favoriteFoodIds: [],
      tastedFoodIds: [], visitedAttractionIds: ['zj-westlake'],
      savedTrips: [{ ...trip, customPlaces: [custom], stops: [{ id: 'legacy-stop', type: 'custom', placeId: custom.id, day: 1, note: '旧记录' }] }],
    }
    expect(parseBackup(JSON.stringify(old))).toMatchObject({
      version: 2, theme: 'song', customPlaces: [custom], activeTripId: trip.id,
      savedTrips: [{ stops: [{ type: 'food', placeId: custom.id, note: '旧记录' }] }],
    })
  })
  it('拒绝非法版本、外链图片、原型字段、无效坐标和不存在的复原引用', () => {
    const base = defaultProgress()
    const changed = (fields: object) => parseBackup(JSON.stringify({ ...base, ...fields }))
    expect(() => changed({ version: 99 })).toThrow('版本')
    expect(() => changed({ customImagesById: { [custom.id]: 'https://example.com/image.jpg' } })).toThrow('图片')
    expect(() => changed({ notesById: JSON.parse('{"__proto__":"x"}') })).toThrow('笔记')
    expect(() => changed({ customPlaces: [{ ...custom, coords: [0, 99] }] })).toThrow('自定义')
    expect(() => changed({ activeTripId: 'absent' })).toThrow('行程编号')
    expect(() => changed({ savedTrips: [{ ...base.savedTrips[0], stops: [
      { ...cloneRoute(curatedRoutes[0]).stops[0], placeId: 'absent-place' },
    ] }] })).toThrow('不存在的宝藏')
  })
})

