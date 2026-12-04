import { provinceByAdcode } from '../provinces'
import type { Attraction, AttractionArt, Coordinates, Difficulty, FoodArt, FoodItem, Season } from '../../types/atlas'

// Regional editors can scan one line per place. The middle dot separates list items inside a field.
const fields = (value: string) => value.split('·').map(item => item.trim()).filter(Boolean)
const numbers = (value: string) => value.split(',').map(Number)
const flagship: ReadonlySet<string> = new Set([
  'bj-palace', 'bj-greatwall', 'cq-dazu', 'fj-gulangyu', 'gs-mogao', 'ha-longmen',
  'hk-victoria', 'hn-zhangjiajie', 'js-suzhou', 'qh-lake', 'sc-jiuzhai', 'sd-taishan',
  'sh-bund', 'sn-army', 'sx-yungang', 'xj-kanas', 'xz-potala', 'zj-westlake',
])
const coordinates = (value: string): Coordinates => {
  const [lng, lat] = numbers(value)
  return [lng, lat]
}

function readRows(source: string, length: number) {
  return source.trim().split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const row = line.split('|').map(value => value.trim())
    if (row.length !== length) throw new Error(`Invalid row ${row[0]}: expected ${length} fields, got ${row.length}`)
    return row
  })
}

export function defineProvince(adcode: number, attractionRows: string, foodRows: string) {
  const province = provinceByAdcode.get(adcode)
  if (!province) throw new Error(`Unknown province ${adcode}`)
  const common = { province: province.name, region: province.region }
  // id | name | city | lng,lat | kind | category/tags | seasons | zh·en wiki | summary
  // peak,offpeak | free policy | extras (name:price:required=1) | booking level | booking tip
  // hours | physical level | audience | steps | tips | pitfalls | linked foods | linked attractions
  const attractions: Attraction[] = readRows(attractionRows, 22).map(row => {
    const [id, name, city, point, kind, taxonomy, seasons, wiki, summary, fares, freePolicy, extras,
      booking, bookingTip, hours, physical, audience, steps, tips, pitfalls, foodIds, attractionIds] = row
    const [category, ...tags] = fields(taxonomy)
    const [wikiTitle, wikiTitleEn] = fields(wiki)
    const [ticketPeak, ticketOffPeak] = numbers(fares)
    const extraCosts = fields(extras).map(extra => {
      const [name, price, required] = extra.split(':')
      return { name, price: Number(price), required: required === '1' }
    })
    const durationHours = Number(hours)
    return {
      ...common, id, name, city, coords: coordinates(point), illustrationKind: kind as AttractionArt,
      category, tags, bestSeasons: [...seasons] as Season[], wikiTitle, wikiTitleEn, summary,
      rating: flagship.has(id) ? 4.9 : kind === 'heritage' || kind === 'lake' ? 4.6 : 4.4,
      popularity: flagship.has(id) ? 98 : booking === '高' ? 90 : booking === '中' ? 75 : 60,
      pricing: {
        ticketPeak, ticketOffPeak, freePolicy, extraCosts,
        estimatedTotal: ticketPeak + extraCosts.reduce((total, extra) => total + extra.price, 0),
        bookingDifficulty: booking as Difficulty, bookingTip,
      },
      guide: {
        duration: `约 ${durationHours} 小时`, durationHours, physicalLevel: physical as Difficulty,
        suitableFor: fields(audience), routeSteps: fields(steps), tips: fields(tips), avoidPitfalls: fields(pitfalls),
      },
      nearbyFoodIds: fields(foodIds), nearbyAttractionIds: fields(attractionIds),
    }
  })
  // id | name | city | lng,lat | kind | category/tags | flavors | spicy | min,max | times | zh·en wiki
  // summary | areas | how to order | pitfalls | linked attractions
  const foods: FoodItem[] = readRows(foodRows, 16).map(row => {
    const [id, name, city, point, kind, taxonomy, flavors, spicy, prices, times, wiki, summary,
      areas, order, pitfalls, attractionIds] = row
    const [category, ...tags] = fields(taxonomy)
    const [wikiTitle, wikiTitleEn] = fields(wiki)
    const [min, max] = numbers(prices)
    return {
      ...common, id, name, city, coords: coordinates(point), illustrationKind: kind as FoodArt,
      category, tags, flavors: fields(flavors), spicyLevel: Number(spicy) as FoodItem['spicyLevel'],
      pricePerPerson: [min, max], avgPrice: Math.round((min + max) / 2), bestTimes: fields(times),
      wikiTitle, wikiTitleEn, summary, recommendedAreas: fields(areas), howToOrder: fields(order),
      avoidPitfalls: fields(pitfalls), relatedAttractionIds: fields(attractionIds),
    }
  })
  return { attractions, foods }
}
