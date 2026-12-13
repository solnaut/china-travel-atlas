import { geoMercator, geoPath } from 'd3-geo'
import { provinces } from '../data'
import type { AtlasProgress, Coordinates, Place, SavedTrip } from '../types/atlas'
import { chinaFeatures, chinaInsetProjection, mainland } from './chinaMap'
import { footprintSummary } from './footprint'
import { encodeTallPoster } from './posterPng'
import { pitfalls, placeCost, practicalSteps, seasonLabel, tripSummary, yuan } from './trip'

const width = 480
const margin = 24
const contentWidth = width - 2 * margin
const scale = 2
const colorNames = ['background', 'surface', 'surface-secondary', 'text', 'text-secondary', 'border',
  'map-ocean', 'map-land', 'map-active', 'map-boundary', 'attraction', 'food', 'route', 'accent'] as const
type Color = typeof colorNames[number]

export const posterSize = (height: number) => ({ width: width * scale, height: Math.ceil(height * scale) })

export function wrapPosterText(text: string, maxWidth: number, measure: (text: string) => number) {
  const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
  return text.split(/\r?\n/).flatMap(paragraph => {
    const lines: string[] = []
    let line = ''
    for (const { segment } of segmenter.segment(paragraph)) {
      if (line && measure(line + segment) > maxWidth) {
        lines.push(line.trimEnd())
        line = ''
      }
      if (line || !lines.length || segment.trim()) line += segment
    }
    return [...lines, line]
  })
}

function posterPainter() {
  const style = getComputedStyle(document.documentElement)
  const colors = Object.fromEntries(colorNames.map(name => [name, style.getPropertyValue('--' + name).trim()])) as Record<Color, string>
  const body = style.getPropertyValue('--font-body').trim()
  const heading = style.getPropertyValue('--font-heading').trim()
  const radius = Number.parseFloat(style.getPropertyValue('--radius'))
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('当前设备无法绘制 PNG 海报。')
  const ctx = context
  const chunks: (() => void)[] = []
  let y = 28

  function box(x: number, top: number, w: number, h: number, fill: Color, stroke?: Color, r = radius) {
    chunks.push(() => {
      ctx.beginPath()
      ctx.roundRect(x, top, w, h, r)
      ctx.fillStyle = colors[fill]
      ctx.fill()
      if (stroke) { ctx.strokeStyle = colors[stroke]; ctx.lineWidth = 1; ctx.stroke() }
    })
  }

  function label(value: string, x: number, top: number, size: number, fill: Color, bold = false, title = false) {
    const font = (bold ? '700 ' : '400 ') + size + 'px ' + (title ? heading : body)
    chunks.push(() => {
      ctx.font = font
      ctx.fillStyle = colors[fill]
      ctx.fillText(value, x, top)
    })
  }

  function lines(value: string, x: number, top: number, max: number, size: number, fill: Color, bold = false, title = false) {
    ctx.font = (bold ? '700 ' : '400 ') + size + 'px ' + (title ? heading : body)
    const wrapped = wrapPosterText(value, max, text => ctx.measureText(text).width)
    wrapped.forEach((line, index) => label(line, x, top + index * (size + 7), size, fill, bold, title))
    return wrapped.length * (size + 7)
  }

  function text(value: string, size: number, fill: Color = 'text', title = false) {
    y += lines(value, margin, y, contentWidth, size, fill, title, title)
  }

  function card(x: number, top: number, w: number, render: () => void) {
    const first = chunks.length
    render()
    y += 4
    box(x, top, w, y - top, 'surface', 'border')
    chunks.splice(first, 0, chunks.pop()!)
  }

  function map(height: number, options: { visited?: Set<string>; wished?: Set<string>; route?: Coordinates[] } = {}) {
    box(margin, y, contentWidth, height, 'map-ocean', 'border')
    const top = y
    const projection = geoMercator().fitExtent(
      [[margin + 12, top + 12], [width - margin - 12, top + height - 12]], mainland)
    chunks.push(() => {
      const draw = geoPath(projection, ctx)
      const land = (path: typeof draw, feature: typeof mainland.features[number]) => {
        ctx.beginPath()
        path(feature)
        const name = feature.properties.name
        ctx.fillStyle = colors[options.visited?.has(name) ? 'map-active' : options.wished?.has(name) ? 'accent' : 'map-land']
        ctx.fill()
        ctx.strokeStyle = colors['map-boundary']
        ctx.lineWidth = .6
        ctx.stroke()
      }
      mainland.features.forEach(feature => land(draw, feature))
      if (options.route?.length) {
        const points = options.route.map(point => projection(point)!)
        ctx.beginPath()
        points.forEach(([x, yy], index) => index ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy))
        ctx.strokeStyle = colors.route
        ctx.lineWidth = 2
        ctx.stroke()
        for (const [x, yy] of points) {
          ctx.beginPath()
          ctx.arc(x, yy, 3, 0, Math.PI * 2)
          ctx.fillStyle = colors.route
          ctx.fill()
          ctx.strokeStyle = colors.surface
          ctx.lineWidth = 1
          ctx.stroke()
        }
      }
      ctx.save()
      ctx.translate(width - margin - 69, top + height - 65)
      ctx.scale(.53, .53)
      ctx.fillStyle = colors['map-ocean']
      ctx.fillRect(0, 0, 112, 105)
      const inset = geoPath(chinaInsetProjection(), ctx)
      for (const feature of chinaFeatures) {
        if (typeof feature.properties.adcode === 'number') land(inset, feature)
        else {
          ctx.beginPath()
          inset(feature)
          ctx.strokeStyle = colors.route
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      }
      ctx.strokeStyle = colors.border
      ctx.strokeRect(0, 0, 112, 105)
      ctx.restore()
    })
    label('南海诸岛', width - margin - 60, top + height - 19, 9, 'text')
    y += height + 18
  }

  function drawPoster(start: number, rows: number) {
    canvas.width = width * scale
    canvas.height = rows
    ctx.setTransform(scale, 0, 0, scale, 0, -start)
    ctx.textBaseline = 'top'
    const gradient = ctx.createLinearGradient(0, 0, width, 500)
    gradient.addColorStop(0, colors.surface)
    gradient.addColorStop(.75, colors.background)
    ctx.fillStyle = gradient
    ctx.fillRect(0, start / scale, width, rows / scale)
    ctx.fillStyle = colors.accent
    ctx.fillRect(margin, 15, 42, 3)
    for (const draw of chunks) draw()
  }

  async function png(): Promise<Blob> {
    const size = posterSize(y + 20)
    // Small strips keep the export within canvas dimensions on mobile and desktop.
    if (size.height > 4096) return encodeTallPoster(size.width, size.height, (start, rows) => {
      drawPoster(start, rows)
      return ctx.getImageData(0, 0, size.width, rows)
    })
    drawPoster(0, size.height)
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法生成这张 PNG 海报。')), 'image/png')
    })
  }

  return { box, card, text, lines, label, map, png, get y() { return y }, set y(next) { y = next } }
}

export async function renderFootprintPoster(progress: AtlasProgress, places: Place[]): Promise<Blob> {
  const page = posterPainter()
  const summary = footprintSummary(progress, places)
  page.text('山河寻味 · 我的中国旅行足迹', 25, 'text', true)
  page.y += 10
  page.map(289, { visited: summary.visitedProvinces, wished: summary.wishedProvinces })
  const column = contentWidth / 4
  page.box(margin, page.y, contentWidth, 66, 'surface', 'border')
  const metrics = [['已点亮省份', summary.visitedProvinces.size + '/34'], ['去过景点', summary.sights],
    ['尝过美食', summary.foods], ['心愿', summary.wishes]] as const
  metrics.forEach(([label, value], i) => {
    page.label(String(value), margin + column * i + 14, page.y + 10, 22, 'attraction', true)
    page.label(label, margin + column * i + 14, page.y + 41, 12, 'text-secondary')
  })
  page.y += 82
  page.text('七大地理区', 18, 'text', true)
  for (const { region, count, total } of summary.regions) {
    page.label(region, margin, page.y, 13, 'text')
    page.box(margin + 53, page.y + 4, contentWidth - 116, 9, 'surface-secondary', undefined, 4)
    if (count) page.box(margin + 53, page.y + 4, (contentWidth - 116) * count / total, 9, 'map-active', undefined, 4)
    page.label(count + ' / ' + total, width - margin - 48, page.y, 13, 'text-secondary')
    page.y += 22
  }
  page.y += 8
  page.text('已点亮省份', 18, 'text', true)
  const lit = provinces.filter(province => summary.visitedProvinces.has(province.name))
  if (!lit.length) page.text('打卡一处景点或美食，即可点亮它所在的省份。', 13, 'text-secondary')
  lit.forEach((province, i) => {
    const x = margin + (i % 6) * 73
    const y = page.y + Math.floor(i / 6) * 35
    page.box(x, y, 65, 27, 'surface', 'food', 4)
    page.label(province.shortName, x + 8, y + 6, 13, 'food', true, true)
  })
  page.y += Math.ceil(lit.length / 6) * 35
  return page.png()
}

export async function renderTripPoster(trip: SavedTrip, places: ReadonlyMap<string, Place>): Promise<Blob> {
  const page = posterPainter()
  const summary = tripSummary(trip, places)
  page.text('山河寻味 · 逛吃行程', 13, 'attraction', true)
  page.text(trip.name, 29, 'text', true)
  page.text(trip.days + ' 天 · ' + seasonLabel(summary.seasonMode) + ' · ' + summary.travelers + ' 人', 15, 'text-secondary')
  page.text('人均 ' + yuan(summary.perPersonTotal) + ' · 同行总计 ' + yuan(summary.groupTotal), 17, 'attraction', true)
  if (summary.notice) page.text(summary.notice, 12, 'text-secondary')
  page.y += 6
  const stops = [...trip.stops].sort((a, b) => a.day - b.day).flatMap(stop => {
    const place = places.get(stop.placeId)
    return place ? [{ stop, place }] : []
  })
  page.map(207, { route: stops.map(({ place }) => place.coords) })
  let number = 0
  for (const { title, timeline, hours, pace, distanceKm, hasLongJump } of summary.dayMetrics) {
    page.text(title + ' · ' + hours + ' 小时 · ' + pace, 19, 'text', true)
    if (distanceKm > 0) page.text('站间直线 ' + Math.round(distanceKm) + ' km' + (hasLongJump ? ' · 含跨城移动' : ''), 13, 'text-secondary')
    if (!timeline.length) page.text('当天还没有安排。', 13, 'text-secondary')
    for (const { stop, line, status } of timeline) {
      const place = places.get(stop.placeId)
      if (!place) continue
      page.y += 4
      const top = page.y
      const x = margin + 12
      const fill = place.type
      page.y += 10
      const details = [
        [++number + '  ' + place.name, 16, fill],
        [place.city + ' · ' + yuan(placeCost(place, summary.seasonMode)) + ' / 人', 12, 'text-secondary'],
        [line, 13, status === 'conflict' ? 'food' : 'attraction'],
        [stop.note ? '备忘 · ' + stop.note : '', 13, 'text'],
        [practicalSteps(place).length ? (place.type === 'food' ? '点单 · ' : '动线 · ') + practicalSteps(place).join(' → ') : '', 13, 'text'],
        [pitfalls(place).length ? '避坑 · ' + pitfalls(place).join('；') : '', 13, 'text-secondary'],
      ] as const
      page.card(margin, top, contentWidth, () => {
        for (const [value, size, color] of details) {
          if (value) page.y += page.lines(value, x, page.y, contentWidth - 24, size, color, size === 16)
        }
      })
      page.y += 6
    }
    page.y += 10
  }
  return page.png()
}
