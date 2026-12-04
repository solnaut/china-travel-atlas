import { provinces } from '../data'
import type { AtlasProgress, Place, ProvinceMeta } from '../types/atlas'
import { favorite, visited } from './filter'

const regions = ['华北', '东北', '华东', '华中', '华南', '西南', '西北']
const geography = (province: ProvinceMeta) => province.region !== '港澳台'
  ? province.region : province.shortName === '台湾' ? '华东' : '华南'

export function footprintSummary(progress: AtlasProgress, places: Place[]) {
  const finished = places.filter(place => visited(place, progress))
  const wished = places.filter(place => favorite(place, progress))
  const visitedProvinces = new Set(finished.map(place => place.province))
  const wishedProvinces = new Set(wished.map(place => place.province))
  const sights = finished.filter(place => place.type === 'attraction').length
  return {
    sights, foods: finished.length - sights, wishes: wished.length, visitedProvinces, wishedProvinces,
    regions: regions.map(region => {
      const members = provinces.filter(province => geography(province) === region)
      return { region, count: members.filter(province => visitedProvinces.has(province.name)).length, total: members.length }
    }),
  }
}
