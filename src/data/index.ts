import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import sourceGeo from './china-geo.json'
import mediaManifest from './media-manifest.json'
import { east } from './regions/east'
import { south } from './regions/south'
import { southwest } from './regions/southwest'
import { northwest } from './regions/northwest'
import { north } from './regions/north'
import { northeast } from './regions/northeast'
import { central } from './regions/central'
import { hmt } from './regions/hmt'

export { provinces, provinceByAdcode } from './provinces'
export { curatedRoutes } from './routes'

export interface ChinaGeoProperties {
  adcode: number | '100000_JD'
  name: string
  center?: [number, number]
  centroid?: [number, number]
}

export const chinaGeo = sourceGeo as FeatureCollection<Polygon | MultiPolygon, ChinaGeoProperties>
const rawBase = import.meta.env.BASE_URL
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
const mediaPath = (path: string) => base + path.replace(/^\/+/, '')
export const mediaCredits = mediaPath('/media/credits.json')
export const media: Readonly<Partial<Record<string, string>>> = Object.fromEntries(
  Object.entries(mediaManifest).map(([id, path]) => [id, mediaPath(path)]),
)

const groups = [...east, ...south, ...southwest, ...northwest, ...north, ...northeast, ...central, ...hmt]
export const attractions = groups.flatMap(group => group.attractions)
export const foods = groups.flatMap(group => group.foods)
export const attractionById = new Map(attractions.map(place => [place.id, place]))
export const foodById = new Map(foods.map(place => [place.id, place]))

// Preserve editorial link order, then backfill reverse links for both kinds of relationship.
for (const attraction of attractions) {
  for (const id of attraction.nearbyFoodIds) {
    const food = foodById.get(id)
    if (food && !food.relatedAttractionIds.includes(attraction.id)) food.relatedAttractionIds.push(attraction.id)
  }
  for (const id of attraction.nearbyAttractionIds) {
    const nearby = attractionById.get(id)
    if (nearby && !nearby.nearbyAttractionIds.includes(attraction.id)) nearby.nearbyAttractionIds.push(attraction.id)
  }
}
for (const food of foods) {
  for (const id of food.relatedAttractionIds) {
    const attraction = attractionById.get(id)
    if (attraction && !attraction.nearbyFoodIds.includes(food.id)) attraction.nearbyFoodIds.push(food.id)
  }
}
