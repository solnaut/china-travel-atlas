import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import mapshaper from 'mapshaper'

const sourceUrl = 'https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json'
const output = new URL('../src/data/china-geo.json', import.meta.url)
const input = process.argv[2]
const response = input ? null : await fetch(sourceUrl, { signal: AbortSignal.timeout(15_000) })
if (response && !response.ok) throw new Error(`GeoJSON download returned ${response.status}`)
const source = JSON.parse(input ? await readFile(input, 'utf8') : await response.text())
const isBoundary = feature => feature.properties.adcode === '100000_JD'
const provinces = source.features.filter(feature => !isBoundary(feature))
const boundary = source.features.find(isBoundary)
assert.equal(provinces.length, 34)
assert.equal(new Set(provinces.map(feature => feature.properties.adcode)).size, 34)
assert.ok(boundary)

const polygons = ({ geometry }) => geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
const ringArea = ring => ring.reduce((area, [x, y], index) => {
  if (!index) return area
  const [px, py] = ring[index - 1]
  return area + px * y - x * py
}, 0) / 2
const roundPoint = point => point.map(value => Math.round(value * 1000) / 1000)
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1]

function quantize(ring) {
  const direction = Math.sign(ringArea(ring))
  const rounded = ring.map(roundPoint).filter((point, index, all) => index === 0 || !samePoint(point, all[index - 1]))
  if (rounded.length >= 4 && Math.sign(ringArea(rounded)) === direction) return rounded

  // Keep sub-grid islets as one quantization cell at their original position.
  const [x, y] = rounded[0]
  const cell = [[x, y], [x + .001, y], [x + .001, y + .001], [x, y + .001], [x, y]].map(roundPoint)
  return direction > 0 ? cell : cell.reverse()
}

function quantizeBoundary(feature) {
  return { ...feature, properties: { ...feature.properties, name: '南海诸岛/九段线' },
    geometry: { ...feature.geometry, coordinates: feature.geometry.coordinates.map(polygon => polygon.map(quantize)) } }
}

const components = provinces.flatMap((feature, index) => polygons(feature).map((coordinates, part) => ({
  type: 'Feature',
  properties: { index, part, detail: [350000, 450000, 810000, 820000].includes(feature.properties.adcode) },
  geometry: { type: 'Polygon', coordinates },
})))
const files = await mapshaper.applyCommands(
  `-i provinces.json -simplify variable dp percentage='detail ? "100%" : "54%"' keep-shapes -o format=geojson provinces-lite.json`,
  { 'provinces.json': JSON.stringify({ type: 'FeatureCollection', features: components }) },
)
const simplifiedParts = JSON.parse(files['provinces-lite.json']).features
const byPart = new Map(simplifiedParts.map(feature => [feature.properties.index + ':' + feature.properties.part, feature]))
const validRing = ring => ring.length >= 4 && samePoint(ring[0], ring.at(-1)) && Math.abs(ringArea(ring)) > 1e-12
const simplified = {
  type: 'FeatureCollection',
  features: provinces.map((feature, index) => {
    const coordinates = polygons(feature).map((polygon, part) => {
      const candidate = byPart.get(index + ':' + part)
      const candidateRings = candidate?.geometry?.type === 'Polygon' ? candidate.geometry.coordinates : []
      const rings = candidateRings.length === polygon.length ? candidateRings : polygon
      const rounded = rings.map(quantize)
      assert.ok(rounded.every(validRing), feature.properties.name)
      return rounded
    })
    return {
      ...feature,
      properties: { ...feature.properties,
        ...(feature.properties.center && { center: roundPoint(feature.properties.center) }),
        ...(feature.properties.centroid && { centroid: roundPoint(feature.properties.centroid) }),
      },
      geometry: {
        type: feature.geometry.type,
        coordinates: feature.geometry.type === 'Polygon' ? coordinates[0] : coordinates,
      },
    }
  }),
}
simplified.features.push(quantizeBoundary(boundary))
// The source contains overlapping pieces and self-intersecting rings.
const repairedFiles = await mapshaper.applyCommands(
  '-i simplified.json -clean rewind allow-overlaps -o format=geojson precision=0.001 fix-geometry final.json',
  { 'simplified.json': JSON.stringify(simplified) },
)
const repaired = JSON.parse(repairedFiles['final.json'])
assert.deepEqual(repaired.features.map(feature => feature.properties.adcode),
  simplified.features.map(feature => feature.properties.adcode))
const repairedBoundary = repaired.features.find(isBoundary)
assert.equal(polygons(repairedBoundary).length, polygons(boundary).length)
assert.ok(repaired.features.every(feature => polygons(feature).every(polygon => polygon.every(validRing))))
const json = JSON.stringify(repaired)
await writeFile(output, json + '\n')
console.log(`GeoJSON: 34 provinces + South China Sea feature, ${Buffer.byteLength(json) + 1} bytes → ${fileURLToPath(output)}`)

