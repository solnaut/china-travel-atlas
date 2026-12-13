import { describe, expect, it } from 'vitest'
import { curatedRoutes } from '../data'
import { defaultProgress, exportBackup, mergeBackup, parseBackup } from '../store/useAtlasStore'
import type { CustomPlaceRecord, UserProgress } from '../types/atlas'
import { provinceAt } from '../utils/chinaMap'
import { emptyFilters, defaultPlaces, filterPlaces, mergePlaces } from '../utils/filter'
import { cloneRoute } from '../utils/trip'

const custom: CustomPlaceRecord = {
  id: 'custom-zj-cake', name: '巷口糯米糍', type: 'food', province: '浙江省', city: '杭州市', coords: [120.15, 30.26],
  summary: '在河坊街找刚蒸好的糕点。', category: '糕点', illustrationKind: 'dessert',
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
  it('按行程票季与每人必花费用筛选，并和餐饮一起按价格排序', () => {
    const palace = defaultPlaces.find(place => place.id === 'bj-palace')!
    const meal = mergePlaces([{ ...custom, price: 45 }]).at(-1)!
    const places = [palace, meal]
    const budget = { ...emptyFilters, budget: '50' as const, sort: 'price' as const }
    expect(filterPlaces(places, budget, progress).map(place => place.id)).toEqual([meal.id])
    expect(filterPlaces(places, budget, progress, 'offPeak').map(place => place.id)).toEqual([palace.id, meal.id])
    expect(filterPlaces(places, { ...emptyFilters, sort: 'price' }, progress, 'peak')
      .map(place => place.id)).toEqual([meal.id, palace.id])
  })
  it('淡季免门票时仍计入必花附加费，不把可选项目算进预算', () => {
    const place = defaultPlaces.find(item => item.id === 'bj-palace')!
    if (place.type !== 'attraction') throw new Error('Missing attraction fixture')
    const fixture = (required: boolean) => ({
      ...place, id: 'test-season', name: '测试样例', pricing: { ...place.pricing, ticketOffPeak: 0,
        extraCosts: [{ name: '测试附加费', required, price: 51 }] },
    })
    const free = { ...emptyFilters, query: '免费', budget: '0' as const }
    expect(filterPlaces([fixture(false)], free, progress, 'offPeak')).toHaveLength(1)
    expect(filterPlaces([fixture(true)], { ...emptyFilters, budget: '50' }, progress, 'offPeak')).toEqual([])
    expect(filterPlaces([fixture(false)], free, progress, 'peak')).toEqual([])
  })
  it('把自定义美食并入地图、搜索和预算筛选，同时保留内置数据', () => {
    const merged = mergePlaces([custom])
    expect(merged).toHaveLength(defaultPlaces.length + 1)
    expect(filterPlaces(merged, { ...emptyFilters, query: '河坊街 糯米糍', province: '浙江省', budget: '50',
      layer: 'food', category: '糕点', spicy: '0', sort: 'price' }, progress)[0]).toMatchObject({
      id: custom.id, type: 'food', illustrationKind: 'dessert', avgPrice: 12, coords: custom.coords, howToOrder: ['来份红糖味'],
    })
  })
  it.each([
    ['川渝火锅', 'cq-hotpot'], ['江南', 'zj-westlake'], ['包邮区', 'sh-bund'], ['岭南', 'gd-tower'], ['潮汕火锅', 'gd-hotpot'],
    ['平路', 'sh-bund'], ['亲子', 'sh-museum'], ['避暑', 'jx-lushan'], ['看雪', 'hlj-ice'],
    ['海边', 'fj-gulangyu'], ['博物馆', 'js-szmuseum'],
  ])('匹配旅行意图 %s', (query, id) => {
    expect(filterPlaces(defaultPlaces, { ...emptyFilters, query }, progress).map(place => place.id)).toContain(id)
  })
  it('低预约难度意图只匹配相应景点', () => {
    const result = filterPlaces(defaultPlaces, { ...emptyFilters, query: '免预约' }, progress)
    expect(result.length).toBeGreaterThan(0)
    expect(result.every(place => place.type === 'attraction' && place.pricing.bookingDifficulty === '低')).toBe(true)
  })
  it('评分排序让有高分关联景点的美食排在低分景点之前', () => {
    const places = [defaultPlaces.find(place => place.id === 'bj-palace')!, defaultPlaces.find(place => place.id === 'bj-duck')!,
      mergePlaces([{ ...custom, id: 'custom-poi', type: 'attraction', illustrationKind: 'lake' }]).at(-1)!]
    expect(filterPlaces(places, { ...emptyFilters, sort: 'rating' }, progress).at(-1)?.id).toBe('custom-poi')
  })
})

it('识别陆上省份并为近海点选取最近省份', () => {
  expect(provinceAt([120.141, 30.253]).name).toBe('浙江省')
  expect(provinceAt([116.397, 39.916]).name).toBe('北京市')
  expect(provinceAt([123, 29.5]).name).toBe('浙江省')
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
  it('合并保留本机设置和记录，重映射碰撞的宝藏、照片、笔记与站点', () => {
    const base = defaultProgress()
    const trip = base.savedTrips[0]
    const current = { ...base, customPlaces: [custom], visitedAttractionIds: ['bj-palace'],
      notesById: { [custom.id]: '本机' }, favoriteFoodIds: [custom.id] }
    const incoming = { ...base, theme: 'song' as const, customPlaces: [{ ...custom, name: '另一家糕点' }],
      visitedAttractionIds: ['bj-palace', 'zj-westlake'], tastedFoodIds: [custom.id], favoriteFoodIds: [custom.id],
      notesById: { [custom.id]: '导入' }, customImagesById: { [custom.id]: 'data:image/jpeg;base64,/9j/2Q==' },
      savedTrips: [{ ...trip, stops: [{ id: 'old-stop', type: 'food' as const, day: 1, placeId: custom.id, note: '' }] }] }
    const { progress, stats } = mergeBackup(current, incoming)
    const added = progress.customPlaces[1].id
    expect(added).not.toBe(custom.id)
    expect(stats).toEqual({ addedVisited: 2, addedWished: 1, addedCustomPlaces: 1, addedTrips: 1 })
    expect(progress).toMatchObject({
      theme: current.theme, activeTripId: trip.id, tastedFoodIds: [added], favoriteFoodIds: [custom.id, added],
      notesById: { [custom.id]: '本机', [added]: '导入' }, customImagesById: { [added]: incoming.customImagesById[custom.id] },
    })
    expect(progress.savedTrips[1]).toMatchObject({ stops: [{ placeId: added }] })
    expect(progress.savedTrips[1].id).not.toBe(trip.id)
    expect(parseBackup(exportBackup(progress))).toEqual(progress)
    expect(mergeBackup(progress, incoming).stats).toEqual({ addedVisited: 0, addedWished: 0, addedCustomPlaces: 0, addedTrips: 0 })
    expect(current.customPlaces).toEqual([custom])
    expect(incoming.savedTrips[0].stops[0].placeId).toBe(custom.id)
  })
  it('校验旺淡季和人数，允许历史行程省略这两个字段', () => {
    const base = defaultProgress()
    const read = (fields: object) => parseBackup(JSON.stringify({ ...base, savedTrips: [{ ...base.savedTrips[0], ...fields }] })).savedTrips[0]
    expect(read({}).travelers).toBeUndefined()
    expect(read({ seasonMode: 'offPeak', travelers: 10 })).toMatchObject({ seasonMode: 'offPeak', travelers: 10 })
    for (const fields of [{ seasonMode: null }, { seasonMode: 'winter' }, { travelers: 0 }, { travelers: 11 }, { travelers: 1.5 }]) {
      expect(() => read(fields)).toThrow('行程')
    }
  })
})

