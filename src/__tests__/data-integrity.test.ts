import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  attractionById, attractions, chinaGeo, curatedRoutes, foodById, foods, provinces,
} from '../data'
import media from '../data/media-manifest.json'
import type { Coordinates } from '../types/atlas'
import { defaultTheme, themeList } from '../config/themes'

const dataUrl = new URL('../data/china-geo.json', import.meta.url)
const publicUrl = new URL('../../public/', import.meta.url)
const majorCodes = [110000, 320000, 330000, 350000, 370000, 430000, 440000, 500000, 510000, 530000, 540000, 610000, 650000]
const validSeasons = ['春', '夏', '秋', '冬']
const hasValues = (items: readonly string[]) => items.length > 0 && items.every(item => item.trim().length > 0)
const nonnegative = (...values: number[]) => values.every(value => Number.isFinite(value) && value >= 0)
const unique = (values: unknown[]) => new Set(values).size === values.length
const inChina = ([lng, lat]: Coordinates) => lng >= 73 && lng <= 136 && lat >= 18 && lat <= 54
const provinceByName = new Map(provinces.map(province => [province.name, province]))

describe('本地地图与省级行政区', () => {
  it('精确匹配省级代码、名称和南海附属要素', () => {
    expect(existsSync(dataUrl)).toBe(true)
    expect(provinces).toHaveLength(34)
    expect(unique(provinces.map(province => province.adcode))).toBe(true)
    expect(unique(provinces.map(province => province.name))).toBe(true)
    const geoProvinces = chinaGeo.features.filter(feature => typeof feature.properties.adcode === 'number')
    expect(geoProvinces).toHaveLength(34)
    expect(chinaGeo.features).toHaveLength(35)
    expect(chinaGeo.features.find(feature => feature.properties.adcode === '100000_JD')?.properties.name).toContain('南海')
    expect(new Map(geoProvinces.map(feature => [feature.properties.adcode, feature.properties.name])))
      .toEqual(new Map(provinces.map(province => [province.adcode, province.name])))
    for (const province of provinces) {
      expect(inChina(province.coords), province.name).toBe(true)
      expect(hasValues([province.shortName, province.abbreviation, province.summary, ...province.bestSeasons]), province.name).toBe(true)
      expect(province.bestSeasons.every(season => validSeasons.includes(season)), province.name).toBe(true)
    }
  })

  it('地图体积、三位坐标、环闭合和面面积满足本地使用约束', () => {
    const bytes = readFileSync(dataUrl).length
    expect(bytes).toBeGreaterThanOrEqual(150_000)
    expect(bytes).toBeLessThanOrEqual(307_200)
    for (const { geometry, properties } of chinaGeo.features) {
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
      expect(polygons.length, properties.name).toBeGreaterThan(0)
      for (const polygon of polygons) for (const [index, ring] of polygon.entries()) {
        if (ring.length < 4 || ring[0][0] !== ring.at(-1)?.[0] || ring[0][1] !== ring.at(-1)?.[1]) {
          throw new Error(`Unclosed ring: ${properties.name}`)
        }
        let area = 0
        for (let i = 0; i < ring.length; i++) {
          const [x, y] = ring[i]
          for (const coordinate of [x, y]) {
            if (!Number.isFinite(coordinate) || Math.abs(coordinate * 1000 - Math.round(coordinate * 1000)) > 1e-7) {
              throw new Error(`Unquantized coordinate: ${properties.name} ${coordinate}`)
            }
          }
          if (i > 0) area += ring[i - 1][0] * y - x * ring[i - 1][1]
        }
        expect(Math.abs(area), `${properties.name} ring ${index}`).toBeGreaterThan(1e-12)
      }
    }
  })
})

describe('全国景点、美食与路线', () => {
  it('达到全国数量并满足逐省及重点省区数量要求', () => {
    expect(attractions.length).toBeGreaterThanOrEqual(125)
    expect(foods.length).toBeGreaterThanOrEqual(105)
    expect(curatedRoutes.length).toBeGreaterThanOrEqual(12)
    for (const province of provinces) {
      const countAttractions = attractions.filter(place => place.province === province.name).length
      const countFoods = foods.filter(place => place.province === province.name).length
      expect(countAttractions, province.name).toBeGreaterThanOrEqual(3)
      expect(countFoods, province.name).toBeGreaterThanOrEqual(3)
      if (majorCodes.includes(province.adcode)) {
        expect(countAttractions, province.name).toBeGreaterThanOrEqual(4)
        expect(countAttractions, province.name).toBeLessThanOrEqual(6)
        expect(countFoods, province.name).toBeGreaterThanOrEqual(4)
        expect(countFoods, province.name).toBeLessThanOrEqual(5)
      }
    }
  })

  it('唯一 ID、经纬度、口径和逐条攻略合法', () => {
    const allPlaces = [...attractions, ...foods]
    expect(unique(allPlaces.map(place => place.id))).toBe(true)
    for (const place of allPlaces) {
      expect(place.id, place.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)+$/)
      expect(inChina(place.coords), place.id).toBe(true)
      expect(provinceByName.get(place.province)?.region, place.id).toBe(place.region)
      expect(hasValues([place.name, place.city, place.category, place.wikiTitle, place.summary]), place.id).toBe(true)
      expect(hasValues(place.tags), place.id).toBe(true)
    }
    for (const { id, pricing, guide, rating, popularity, bestSeasons } of attractions) {
      const { ticketPeak, ticketOffPeak, estimatedTotal, extraCosts } = pricing
      expect(nonnegative(ticketPeak, ticketOffPeak, estimatedTotal), id).toBe(true)
      expect(ticketPeak, id).toBeGreaterThanOrEqual(ticketOffPeak)
      expect(estimatedTotal, id).toBe(ticketPeak + extraCosts.reduce((sum, extra) => sum + extra.price, 0))
      expect(extraCosts.every(extra => extra.name && nonnegative(extra.price) && typeof extra.required === 'boolean'), id).toBe(true)
      expect(hasValues([pricing.bookingTip, pricing.freePolicy, guide.duration]), id).toBe(true)
      expect(['低', '中', '高'], id).toContain(pricing.bookingDifficulty)
      expect(['低', '中', '高'], id).toContain(guide.physicalLevel)
      expect(rating >= 0 && rating <= 5 && popularity >= 0 && popularity <= 100, id).toBe(true)
      expect(guide.durationHours, id).toBeGreaterThan(0)
      expect(bestSeasons.length, id).toBeGreaterThan(0)
      expect(bestSeasons.every(season => validSeasons.includes(season)), id).toBe(true)
      expect([3, 4], id).toContain(guide.routeSteps.length)
      expect([2, 3], id).toContain(guide.avoidPitfalls.length)
      expect([guide.routeSteps, guide.avoidPitfalls, guide.suitableFor, guide.tips].every(hasValues), id).toBe(true)
    }
    for (const { id, pricePerPerson: [min, max], avgPrice, spicyLevel, bestTimes, howToOrder, avoidPitfalls, flavors, recommendedAreas } of foods) {
      expect(nonnegative(min, max, avgPrice) && min <= avgPrice && avgPrice <= max, id).toBe(true)
      expect([0, 1, 2, 3], id).toContain(spicyLevel)
      expect([2, 3], id).toContain(howToOrder.length)
      expect([2, 3], id).toContain(avoidPitfalls.length)
      expect([howToOrder, avoidPitfalls, bestTimes, flavors, recommendedAreas].every(hasValues), id).toBe(true)
    }
  })

  it('校验景点、美食、路线引用以及反向关联', () => {
    for (const { id, nearbyFoodIds, nearbyAttractionIds } of attractions) {
      expect(unique(nearbyFoodIds) && unique(nearbyAttractionIds), id).toBe(true)
      for (const related of nearbyFoodIds) expect(foodById.get(related)?.relatedAttractionIds, `${id} → ${related}`).toContain(id)
      for (const related of nearbyAttractionIds) {
        expect(id, related).not.toBe(related)
        expect(attractionById.get(related)?.nearbyAttractionIds, `${id} → ${related}`).toContain(id)
      }
    }
    for (const { id, relatedAttractionIds } of foods) {
      expect(unique(relatedAttractionIds), id).toBe(true)
      for (const related of relatedAttractionIds) expect(attractionById.get(related)?.nearbyFoodIds, `${id} → ${related}`).toContain(id)
    }
    expect(unique(curatedRoutes.map(route => route.id))).toBe(true)
    for (const route of curatedRoutes) {
      const [low, high] = route.estimatedBudget
      expect(nonnegative(low, high) && low <= high, route.id).toBe(true)
      expect(route.stops.length, route.id).toBeGreaterThanOrEqual(2)
      expect(new Set(route.stops.map(stop => stop.day)).size, route.id).toBe(route.days)
      expect(new Set(route.stops.map(stop => stop.type)), route.id).toEqual(new Set(['attraction', 'food']))
      let day = 1
      for (const stop of route.stops) {
        expect(Number.isInteger(stop.day) && stop.day >= day && stop.day <= route.days, route.id).toBe(true)
        expect((stop.type === 'food' ? foodById : attractionById).get(stop.id)?.region, `${route.id} → ${stop.id}`).toBe(route.region)
        expect(stop.note.trim(), stop.id).toBeTruthy()
        day = stop.day
      }
    }
  })
})

describe('离线图片与皮肤', () => {
  it('本地清单只含真实且有图片签名的项目资源', () => {
    expect(Object.keys(media).length).toBeGreaterThanOrEqual(213)
    const mediaRoot = fileURLToPath(new URL('media/', publicUrl))
    const files = readdirSync(mediaRoot, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile() && relative(mediaRoot, entry.parentPath))
      .map(entry => ['/media', relative(mediaRoot, entry.parentPath).replaceAll('\\', '/'), entry.name].join('/'))
    expect(files.sort()).toEqual(Object.values(media).sort())
    const credits: Record<string, { path: string; source: string; author?: string; license?: string }> =
      JSON.parse(readFileSync(new URL('media/credits.json', publicUrl), 'utf8'))
    expect(Object.keys(credits).sort()).toEqual(Object.keys(media).sort())
    for (const [id, path] of Object.entries(media)) {
      const group = attractionById.has(id) ? 'attractions' : foodById.has(id) ? 'foods' : null
      expect(group, id).not.toBeNull()
      expect(path, id).toBe(`/media/${group}/${id}.webp`)
      const content = readFileSync(new URL(path!.slice(1), publicUrl))
      expect(content.length, id).toBeGreaterThan(1024)
      expect(content.toString('ascii', 0, 4), id).toBe('RIFF')
      expect(content.toString('ascii', 8, 12), id).toBe('WEBP')
      expect(content.readUInt32LE(4) + 8, id).toBe(content.length)
      for (let offset = 12; offset < content.length;) {
        expect(['EXIF', 'XMP ', 'ICCP'], id).not.toContain(content.toString('ascii', offset, offset + 4))
        const length = content.readUInt32LE(offset + 4)
        offset += 8 + length + (length % 2)
        expect(offset, id).toBeLessThanOrEqual(content.length)
      }
      expect(credits[id]?.path, id).toBe(path)
      expect(credits[id]?.source, id).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
      expect(credits[id]?.license, id).toBeTruthy()
    }
  })

  it('四种主题提供完全一致的变量契约', () => {
    expect(defaultTheme).toBe('magazine')
    expect(themeList.map(theme => theme.id)).toEqual(['magazine', 'nightmap', 'song', 'film'])
    const css = readFileSync(new URL('../styles/themes.css', import.meta.url), 'utf8')
    const expected = [
      'background', 'surface', 'surface-secondary', 'text', 'text-secondary', 'border',
      'map-ocean', 'map-land', 'map-hover', 'map-active', 'map-boundary', 'map-grid',
      'attraction', 'attraction-tint', 'food', 'food-tint', 'route', 'accent', 'font-body', 'font-heading', 'shadow', 'radius',
    ].sort()
    for (const theme of themeList) {
      const block = css.match(new RegExp(`\\[data-theme="${theme.id}"\\]\\s*\\{([^}]+)\\}`))?.[1] ?? ''
      expect([...block.matchAll(/--([\w-]+):/g)].map(match => match[1]).sort(), theme.id).toEqual(expected)
    }
  })
})
