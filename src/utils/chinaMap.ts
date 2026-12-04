import { geoContains, geoMercator } from 'd3-geo'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { chinaGeo, provinceByAdcode, provinces } from '../data'
import type { ChinaGeoProperties } from '../data'
import type { Coordinates } from '../types/atlas'

// GeoJSON exterior rings use the opposite winding from D3's spherical renderer.
export const chinaFeatures = chinaGeo.features.map(feature => ({
  ...feature, geometry: feature.geometry.type === 'Polygon'
    ? { type: 'Polygon' as const, coordinates: feature.geometry.coordinates.map(ring => [...ring].reverse()) }
    : { type: 'MultiPolygon' as const, coordinates: feature.geometry.coordinates.map(polygon => polygon.map(ring => [...ring].reverse())) },
}))
export const mainland: FeatureCollection<Polygon | MultiPolygon, ChinaGeoProperties> = {
  type: 'FeatureCollection',
  features: chinaFeatures.filter(feature => typeof feature.properties.adcode === 'number').map(feature => {
    if (feature.geometry.type === 'MultiPolygon') {
      return { ...feature, geometry: { type: 'MultiPolygon', coordinates: feature.geometry.coordinates
        .filter(polygon => polygon[0][0][1] >= 17) } }
    }
    return feature
  }),
}
export const chinaInsetProjection = () =>
  geoMercator().center([114.5, 14.3]).translate([56, 54]).scale(231).clipExtent([[0, 0], [112, 105]])

export function provinceAt(coords: Coordinates) {
  const containing = chinaFeatures.find(feature =>
    typeof feature.properties.adcode === 'number' && geoContains(feature, coords))
  if (typeof containing?.properties.adcode === 'number') {
    const province = provinceByAdcode.get(containing.properties.adcode)
    if (province) return province
  }
  // Compare boundary segments in longitude scaled to the pick's latitude.
  const [lng, lat] = coords
  const scale = Math.cos(lat * Math.PI / 180)
  let distance = Infinity
  let code: number | undefined
  for (const { geometry, properties } of mainland.features) {
    if (typeof properties.adcode !== 'number') continue
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    for (const [ring] of polygons) {
      for (let i = 1; i < ring.length; i++) {
        const ax = (ring[i - 1][0] - lng) * scale
        const ay = ring[i - 1][1] - lat
        const dx = (ring[i][0] - ring[i - 1][0]) * scale
        const dy = ring[i][1] - ring[i - 1][1]
        const length = dx * dx + dy * dy
        const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0
        const gap = (ax + t * dx) ** 2 + (ay + t * dy) ** 2
        if (gap < distance) { distance = gap; code = properties.adcode }
      }
    }
  }
  return provinceByAdcode.get(code ?? -1) ?? provinces[0]
}
