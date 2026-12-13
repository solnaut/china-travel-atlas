import { attractions, foods, provinces } from '../data'
import type { AtlasProgress, AttractionArt, CustomPlaceRecord, FoodArt, Place, Season, SeasonMode } from '../types/atlas'
import { placeCost } from './trip'

export const provinceByName = new Map(provinces.map(province => [province.name, province]))
export const seasons: Season[] = ['春', '夏', '秋', '冬']
export const currentSeason = seasons[Math.floor(((new Date().getMonth() + 10) % 12) / 3)]
export const attractionArt: Record<AttractionArt, string> = {
  snow: '雪山', lake: '湖泊', town: '古镇', heritage: '古建', island: '海岛', canyon: '峡谷', grassland: '草原', city: '城市',
}
export const foodArt: Record<FoodArt, string> = {
  hotpot: '火锅', noodles: '粉面', 'dim-sum': '茶点', grill: '烧烤', snack: '小吃', seafood: '海鲜', meal: '正餐', dessert: '甜品',
}
export const defaultPlaces: Place[] = [
  ...attractions.map(place => ({ ...place, type: 'attraction' as const })),
  ...foods.map(place => ({ ...place, type: 'food' as const })),
]

export function mergePlaces(custom: CustomPlaceRecord[]): Place[] {
  return [...defaultPlaces, ...custom.map((place): Place => {
    const province = provinceByName.get(place.province)!
    const common = { ...place, tags: [place.category], region: province.region, wikiTitle: place.name }
    if (place.type === 'food') return {
      ...common, type: 'food', illustrationKind: place.illustrationKind as FoodArt, flavors: [], spicyLevel: 0,
      pricePerPerson: [place.price, place.price], avgPrice: place.price, bestTimes: [],
      recommendedAreas: [], howToOrder: place.practicalTips, relatedAttractionIds: [],
    }
    return {
      ...common, type: 'attraction', illustrationKind: place.illustrationKind as AttractionArt,
      bestSeasons: province.bestSeasons, rating: 0, popularity: 0,
      pricing: {
        ticketPeak: place.price, ticketOffPeak: place.price, freePolicy: '', extraCosts: [],
        estimatedTotal: place.price, bookingDifficulty: '低', bookingTip: '',
      },
      guide: {
        duration: '', durationHours: 0, physicalLevel: '低', suitableFor: [],
        routeSteps: place.practicalTips, tips: [], avoidPitfalls: place.avoidPitfalls,
      },
      nearbyFoodIds: [], nearbyAttractionIds: [],
    }
  })]
}

export type Layer = 'all' | 'attraction' | 'food' | 'footprint'
export type ViewportBounds = [west: number, south: number, east: number, north: number]
export interface Filters {
  query: string
  layer: Layer
  province: string
  season: Season | ''
  budget: '' | '0' | '50' | '150'
  category: string
  flavor: string
  spicy: string
  sort: 'recommended' | 'price' | 'rating'
  bounds?: ViewportBounds
}

export const emptyFilters: Filters = {
  query: '', layer: 'all', province: '', season: '', budget: '', category: '', flavor: '', spicy: '',
  sort: 'recommended',
}

type ProgressLists = Pick<AtlasProgress,
  'visitedAttractionIds' | 'tastedFoodIds' | 'favoriteAttractionIds' | 'favoriteFoodIds'>

export const visited = (place: Place, progress: ProgressLists) =>
  (place.type === 'attraction' ? progress.visitedAttractionIds : progress.tastedFoodIds).includes(place.id)
export const favorite = (place: Place, progress: ProgressLists) =>
  (place.type === 'attraction' ? progress.favoriteAttractionIds : progress.favoriteFoodIds).includes(place.id)

function normalize(value: string) {
  return value.toLowerCase().normalize('NFKC').replace(/[\s·、，,]/g, '')
}

const provinceIntent = (prefixes: string[]) => (place: Place) => prefixes.some(prefix => place.province.startsWith(prefix))
const jiangnan = provinceIntent(['江苏', '浙江', '上海'])
const easyWalk = (place: Place) => place.type === 'attraction' && place.guide.physicalLevel === '低'
const easyBooking = (place: Place) => place.type === 'attraction' && place.pricing.bookingDifficulty === '低'
const snow = (place: Place) => place.type === 'attraction' && /雪山|冰雪|赏雪|看雪|冰川|雪景|滑雪|雪乡/.test(
  [place.name, place.category, place.summary, ...place.guide.routeSteps].join(' '))
const coast = (place: Place) => place.type === 'attraction' && (place.illustrationKind === 'island' ||
  /海边|海岸|海滨|滨海|海岛|沙滩|海湾/.test([place.name, place.category, place.summary].join(' ')))
const intents = new Map<string, (place: Place) => boolean>([
  ['川渝', provinceIntent(['四川', '重庆'])], ['江南', jiangnan], ['包邮区', jiangnan],
  ['岭南', provinceIntent(['广东', '广西', '海南'])], ['潮汕', place => /潮州|汕头|揭阳/.test(place.city)],
  ['不爬山', easyWalk], ['平路', easyWalk], ['轻松', easyWalk], ['免预约', easyBooking], ['随去', easyBooking],
  ['亲子', place => place.type === 'attraction' && place.guide.suitableFor.some(item => item.includes('亲子'))],
  ['避暑', place => place.type === 'attraction' && (place.bestSeasons.includes('夏') &&
    /避暑|高山|草原|森林|峡谷|凉爽/.test([place.category, place.summary, ...place.tags].join(' ')))],
  ['赏雪', snow], ['看雪', snow], ['海边', coast], ['海岛', coast],
  ['博物馆', place => place.type === 'attraction' && /博物馆|博物院|纪念馆|展览馆/.test(place.name + place.category)],
])
const intentPattern = new RegExp('(' + [...intents.keys()].join('|') + ')')
const attractionRatings = new Map(attractions.map(place => [place.id, place.rating]))

export function filterPlaces(places: Place[], filters: Filters, progress: ProgressLists, seasonMode: SeasonMode = 'peak') {
  // Visit season controls recommendations; the active trip determines ticket costs.
  const cost = (place: Place) => placeCost(place, seasonMode)
  const terms = filters.query.trim().split(/[\s、，,]+/).flatMap(term => normalize(term).split(intentPattern)).filter(Boolean)
  const result = places.filter(place => {
    if (filters.layer === 'footprint' && !visited(place, progress) && !favorite(place, progress)) return false
    if ((filters.layer === 'attraction' || filters.layer === 'food') && place.type !== filters.layer) return false
    if (filters.province && filters.province !== place.province) return false
    if (filters.category && filters.category !== place.category) return false
    if (filters.flavor && (place.type !== 'food' || !place.flavors.includes(filters.flavor))) return false
    if (filters.spicy && (place.type !== 'food' || place.spicyLevel !== Number(filters.spicy))) return false
    if (filters.season) {
      const best = place.type === 'attraction' ? place.bestSeasons : provinceByName.get(place.province)?.bestSeasons
      if (!best?.includes(filters.season)) return false
    }
    if (filters.budget && cost(place) > Number(filters.budget)) return false
    if (filters.bounds) {
      const [west, south, east, north] = filters.bounds
      const [lng, lat] = place.coords
      const withinLongitude = west <= east ? lng >= west && lng <= east : lng >= west || lng <= east
      if (!withinLongitude || lat < south || lat > north) return false
    }
    if (!terms.length) return true
    const keywords = [
      place.name, place.wikiTitle, place.wikiTitleEn ?? '', place.province, place.city, place.region, place.category, place.summary, ...place.tags,
      cost(place) === 0 ? '免费' : '',
      place.type === 'attraction'
        ? [place.illustrationKind === 'snow' ? '雪山' : '', place.illustrationKind === 'island' ? '海岛' : '',
          ...place.guide.routeSteps].join(' ')
        : [...place.flavors, ...place.bestTimes, ...place.recommendedAreas].join(' '),
    ]
    if (place.province === '四川省' && ['阿坝', '甘孜', '雅安'].some(city => place.city.includes(city))) keywords.push('川西')
    const searchable = normalize(keywords.join('|'))
    if (normalize(place.name) === normalize(filters.query) || normalize(place.wikiTitle) === normalize(filters.query)) return true
    return terms.every(term => intents.get(term)?.(place) ?? searchable.includes(term))
  })
  if (filters.sort === 'price') return result.sort((a, b) => cost(a) - cost(b))
  if (filters.sort === 'rating') {
    const ratings = new Map(attractionRatings)
    for (const place of places) if (place.type === 'attraction') ratings.set(place.id, place.rating)
    const rating = (place: Place) => place.type === 'attraction' ? place.rating :
      Math.max(0, ...place.relatedAttractionIds.map(id => ratings.get(id) ?? 0)) || 4
    return result.sort((a, b) => rating(b) - rating(a))
  }
  if (terms.length) {
    const exact = normalize(filters.query)
    const score = (place: Place) => {
      const name = normalize(place.name)
      const alias = normalize(place.wikiTitle)
      const exactMatch = name === exact ? 2 : alias === exact ? 1 : 0
      return exactMatch * (terms.length + 1) + terms.filter(term => name.includes(term)).length
    }
    return result.sort((a, b) => score(b) - score(a))
  }
  if (filters.layer === 'all' || filters.layer === 'footprint') {
    const sights = result.filter(place => place.type === 'attraction')
    const tastes = result.filter(place => place.type === 'food')
    return Array.from({ length: Math.max(sights.length, tastes.length) }, (_, index) =>
      [sights[index], tastes[index]].filter(Boolean)).flat()
  }
  return result
}

