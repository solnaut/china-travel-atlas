import { attractions, foods, provinces } from '../data'
import type { AtlasProgress, CustomPlaceRecord, Place, Season } from '../types/atlas'
import { placeCost } from './trip'

export const provinceByName = new Map(provinces.map(province => [province.name, province]))
export const seasons: Season[] = ['春', '夏', '秋', '冬']
export const currentSeason = seasons[Math.floor(((new Date().getMonth() + 10) % 12) / 3)]
export const defaultPlaces: Place[] = [
  ...attractions.map(place => ({ ...place, type: 'attraction' as const })),
  ...foods.map(place => ({ ...place, type: 'food' as const })),
]

export function mergePlaces(custom: CustomPlaceRecord[]): Place[] {
  return [...defaultPlaces, ...custom.map((place): Place => {
    const province = provinceByName.get(place.province)!
    const common = { ...place, tags: [place.category], region: province.region, wikiTitle: place.name }
    if (place.type === 'food') return {
      ...common, type: 'food', illustrationKind: 'meal', flavors: [], spicyLevel: 0,
      pricePerPerson: [place.price, place.price], avgPrice: place.price, bestTimes: [],
      recommendedAreas: [], howToOrder: place.practicalTips, relatedAttractionIds: [],
    }
    return {
      ...common, type: 'attraction', illustrationKind: 'city',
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

export function filterPlaces(places: Place[], filters: Filters, progress: ProgressLists) {
  const terms = filters.query.trim().split(/\s+/).map(normalize).filter(Boolean)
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
    if (filters.budget && placeCost(place) > Number(filters.budget)) return false
    if (filters.bounds) {
      const [west, south, east, north] = filters.bounds
      const [lng, lat] = place.coords
      const withinLongitude = west <= east ? lng >= west && lng <= east : lng >= west || lng <= east
      if (!withinLongitude || lat < south || lat > north) return false
    }
    if (!terms.length) return true
    const keywords = [
      place.name, place.wikiTitle, place.wikiTitleEn ?? '', place.province, place.city, place.region, place.category, place.summary, ...place.tags,
      placeCost(place) === 0 ? '免费' : '',
      place.type === 'attraction'
        ? [place.illustrationKind === 'snow' ? '雪山' : '', place.illustrationKind === 'island' ? '海岛' : '',
          ...place.guide.routeSteps].join(' ')
        : [...place.flavors, ...place.bestTimes, ...place.recommendedAreas].join(' '),
    ]
    if (place.province === '四川省' && ['阿坝', '甘孜', '雅安'].some(city => place.city.includes(city))) keywords.push('川西')
    const searchable = normalize(keywords.join('|'))
    return terms.every(term => searchable.includes(term))
  })
  const rating = (place: Place) => place.type === 'attraction' ? place.rating : 0
  if (filters.sort === 'price') return result.sort((a, b) => placeCost(a) - placeCost(b))
  if (filters.sort === 'rating') return result.sort((a, b) => rating(b) - rating(a))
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

