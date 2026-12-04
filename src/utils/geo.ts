import type { Coordinates, Place, TripStop } from '../types/atlas'

export function haversine([lng1, lat1]: Coordinates, [lng2, lat2]: Coordinates) {
  const radians = Math.PI / 180
  const a = Math.sin((lat2 - lat1) * radians / 2) ** 2 +
    Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin((lng2 - lng1) * radians / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)))
}

export function routeDistance(points: Coordinates[]) {
  return points.slice(1).reduce((sum, point, index) => sum + haversine(points[index], point), 0)
}

function optimizePath(stops: TripStop[], coords: (stop: TripStop) => Coordinates) {
  if (stops.length < 3) return stops
  const [first, ...remaining] = stops
  const ordered = [first]
  while (remaining.length) {
    const from = coords(ordered.at(-1)!)
    let closest = 0
    let best = Infinity
    remaining.forEach((stop, index) => {
      const distance = haversine(from, coords(stop))
      if (distance < best) { best = distance; closest = index }
    })
    ordered.push(remaining.splice(closest, 1)[0])
  }
  for (let pass = 0; pass < 12; pass++) {
    let improved = false
    for (let i = 1; i < ordered.length - 1; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        const a = coords(ordered[i - 1])
        const b = coords(ordered[i])
        const c = coords(ordered[j])
        const d = ordered[j + 1]
        const change = haversine(a, c) - haversine(a, b) +
          (d ? haversine(b, coords(d)) - haversine(c, coords(d)) : 0)
        if (change < -0.00001) {
          ordered.splice(i, j - i + 1, ...ordered.slice(i, j + 1).reverse())
          improved = true
        }
      }
    }
    if (!improved) break
  }
  return routeDistance(ordered.map(coords)) < routeDistance(stops.map(coords)) ? ordered : stops
}

export function optimizeTrip(stops: TripStop[], places: ReadonlyMap<string, Place>, byDay = true) {
  const ordered = [...stops].sort((a, b) => a.day - b.day)
  const located = ordered.filter(stop => places.has(stop.placeId))
  const coords = (stop: TripStop) => places.get(stop.placeId)!.coords
  const beforeKm = routeDistance(located.map(coords))
  const days = [...new Set(located.map(stop => stop.day))]
  const optimized = byDay
    ? days.flatMap(day => optimizePath(located.filter(stop => stop.day === day), coords))
    : optimizePath(located, coords).map((stop, index) => ({ ...stop, day: located[index].day }))
  const afterKm = routeDistance(optimized.map(coords))
  if (afterKm >= beforeKm) return { stops: ordered, beforeKm, afterKm: beforeKm }
  let index = 0
  return {
    stops: ordered.map(stop => places.has(stop.placeId) ? optimized[index++] : stop),
    beforeKm, afterKm,
  }
}

export function nearbyPlaces(origin: Place, places: Place[], maxKm = 120) {
  return places.filter(place => place.id !== origin.id)
    .map(place => ({ place, km: haversine(origin.coords, place.coords) }))
    .filter(({ km }) => km <= maxKm)
    .sort((a, b) => a.km - b.km)
}

