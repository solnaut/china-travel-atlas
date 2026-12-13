import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { MouseEvent, PointerEvent, Ref } from 'react'
import { geoGraticule, geoMercator, geoPath } from 'd3-geo'
import { Crosshair, Focus, Minus, Plus, X } from 'lucide-react'
import { mediaCredits, provinces } from '../data'
import type { AtlasProgress, Coordinates, Place, ProvinceMeta, Season, SeasonMode } from '../types/atlas'
import { favorite, visited, currentSeason } from '../utils/filter'
import type { ViewportBounds } from '../utils/filter'
import { formatPrice, placeCost } from '../utils/trip'
import { haversine } from '../utils/geo'
import { chinaFeatures, chinaInsetProjection, mainland, provinceAt } from '../utils/chinaMap'
import { validCoords } from '../store/useAtlasStore'
import type { MapPick } from './AddPlaceModal'
import { ArtworkCover } from './ArtworkCover'

type View = { x: number; y: number; k: number }
type Position = { x: number; y: number }
type Point = Position & { place: Place }
type Bounds = [[number, number], [number, number]]
type RouteStop = { place: Place; day: number }
type Paint = 'density' | 'season' | 'footprint'
const initialView: View = { x: 0, y: 0, k: 1 }
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const zoomLevel = (k: number) => clamp(k, 1, 12)
const midpoint = (a: Position, b: Position) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y)
const paintLabels: Record<Paint, string> = { density: '景食热度', season: '当季推荐', footprint: '我的足迹' }

function zoomAt(view: View, k: number, from: Position, to = from): View {
  return { x: to.x - (from.x - view.x) * k / view.k, y: to.y - (from.y - view.y) * k / view.k, k }
}

function clampView(view: View, width: number, height: number, [[left, top], [right, bottom]]: Bounds, land: Position[]): View {
  const k = zoomLevel(view.k)
  const edgeX = Math.min(width * .34, (right - left) * k * .42)
  const edgeY = Math.min(height * .32, (bottom - top) * k * .42)
  let x = clamp(view.x, edgeX - right * k, width - edgeX - left * k)
  let y = clamp(view.y, edgeY - bottom * k, height - edgeY - top * k)
  const insetX = Math.min(78, width * .19)
  const insetY = Math.min(82, height * .19)
  let nearest = { x: 0, y: 0 }
  let shortest = Infinity
  // The mainland bounding box includes empty corners. Keep a point on land accessible there too.
  for (const anchor of land) {
    const screenX = anchor.x * k + x
    const screenY = anchor.y * k + y
    const dx = clamp(screenX, insetX, width - insetX) - screenX
    const dy = clamp(screenY, insetY, height - insetY) - screenY
    const shift = dx * dx + dy * dy
    if (!shift) return { x, y, k }
    if (shift < shortest) {
      shortest = shift
      nearest = { x: dx, y: dy }
    }
  }
  x += nearest.x
  y += nearest.y
  return { x, y, k }
}

function layoutSearchPins(points: Point[], width: number, height: number) {
  const placed: Point[] = []
  const left = Math.min(67, width / 2)
  const top = Math.min(104, height * .22)
  const bottom = Math.max(top, height - 92)
  const slots: Position[] = []
  for (let y = top; y <= bottom; y += 34) {
    for (let x = left; x <= width - left; x += 128) slots.push({ x, y })
    slots.push({ x: width - left, y })
  }
  for (const point of points) {
    const ideal = { x: clamp(point.x, left, width - left), y: clamp(point.y, top, bottom) }
    const available = (candidate: Position) => placed.every(other =>
      Math.abs(candidate.x - other.x) >= 128 || Math.abs(candidate.y - other.y) >= 34)
    const nearest = available(ideal) ? ideal : slots.filter(available).sort((a, b) => distance(a, ideal) - distance(b, ideal))[0]
    placed.push({ ...point, ...(nearest ?? ideal) })
  }
  return placed
}

const insetProjection = chinaInsetProjection()
const insetPath = geoPath(insetProjection)
const insetLand = chinaFeatures.filter(feature => typeof feature.properties.adcode === 'number').map(feature => insetPath(feature)).filter(Boolean).join('')
const insetLine = insetPath(chinaFeatures.find(feature => feature.properties.adcode === '100000_JD')!) ?? ''
const grid = geoGraticule().extent([[70, 15], [137, 55]]).step([5, 5])()

export interface AtlasMapHandle {
  flyTo(coords: Coordinates, zoom?: number): void
  focusProvince(province: ProvinceMeta): void
  fitPlaces(places: Place[], bottomInset?: number): void
  resetView(): void
}

interface Props {
  ref: Ref<AtlasMapHandle>
  allPlaces: Place[]
  visiblePlaces: Place[]
  selectedProvince: string
  selectedPlace?: Place
  season: Season | ''
  seasonMode: SeasonMode
  progress: AtlasProgress
  hovered: string
  route: RouteStop[]
  directPins: boolean
  tripIds: ReadonlySet<string>
  previewName: string
  onClearPreview(): void
  linked: boolean
  onLink(linked: boolean): void
  onBounds(bounds: ViewportBounds): void
  onProvince(province: ProvinceMeta): void
  onReset(): void
  onHover(id: string): void
  onPlace(place: Place): void
  onTrip(place: Place): void
  picking: boolean
  onPick(pick: MapPick): void
  onCancelPick(): void
}

export function ChinaAtlasMap(props: Props) {
  const { allPlaces, visiblePlaces, selectedProvince, selectedPlace, season, progress, hovered, route, linked, directPins } = props
  const [view, setView] = useState(initialView)
  const liveView = useRef(initialView)
  const [size, setSize] = useState({ width: 980, height: 730 })
  const [paint, setPaint] = useState<Paint>('density')
  const [hoverProvince, setHoverProvince] = useState<{ province: ProvinceMeta; x: number; y: number }>()
  const [clusterMenu, setClusterMenu] = useState<ReadonlySet<string>>()
  const menuPlaces = clusterMenu && !directPins ? visiblePlaces.filter(place => clusterMenu.has(place.id)) : []
  const [pickWarning, setPickWarning] = useState(false)
  useEffect(() => {
    if (!props.picking) return
    setPickWarning(false)
    setHoverProvince(undefined)
    setClusterMenu(undefined)
    window.clearTimeout(provinceClick.current)
  }, [props.picking])
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const pointers = useRef(new Map<number, Position>())
  const gestureMoved = useRef(false)
  const suppressClick = useRef(false)
  const provinceClick = useRef<number | undefined>(undefined)
  const { width, height } = size
  const layout = useMemo(() => {
    const gutter = width < 600 ? 12 : 48
    const top = width < 600 ? 85 : 104
    const bottom = Math.max(top + 70, height - (width < 600 ? 135 : 112))
    const projection = geoMercator().fitExtent([[gutter, top], [width - gutter, bottom]], mainland)
    const draw = geoPath(projection)
    const land = new Map<string, Position>()
    for (const feature of mainland.features) {
      const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates
      for (const [outer] of polygons) {
        for (const [lon, lat] of outer) {
          const [x, y] = projection([lon, lat])!
          const key = Math.floor(x / 8) + ':' + Math.floor(y / 8)
          if (!land.has(key)) land.set(key, { x, y })
        }
      }
    }
    return {
      projection, graticule: draw(grid) ?? '',
      bounds: draw.bounds(mainland), land: [...land.values()],
      shapes: mainland.features.map(feature => ({
        province: provinces.find(province => province.adcode === feature.properties.adcode)!,
        d: draw(feature) ?? '', bounds: draw.bounds(feature),
        label: projection(feature.properties.centroid ?? feature.properties.center!)!,
      })),
    }
  }, [width, height])

  const constrain = useCallback((next: View) => clampView(next, width, height, layout.bounds, layout.land), [width, height, layout])
  const updateView = useCallback((next: View) => {
    const bounded = constrain(next)
    liveView.current = bounded
    setView(bounded)
  }, [constrain])

  function animateTo(target: View) {
    cancelAnimationFrame(frame.current)
    window.clearTimeout(provinceClick.current)
    target = constrain(target)
    setHoverProvince(undefined)
    setClusterMenu(undefined)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      updateView(target)
      return
    }
    const start = liveView.current
    const started = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / 420)
      const eased = 1 - (1 - t) ** 3
      updateView({
        x: start.x + (target.x - start.x) * eased,
        y: start.y + (target.y - start.y) * eased,
        k: start.k + (target.k - start.k) * eased,
      })
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }

  function focusPoint([x, y]: number[], k: number) {
    animateTo({ x: width / 2 - x * k, y: height * 0.48 - y * k, k })
  }

  function fitBounds([[x1, y1], [x2, y2]]: Bounds, min: number, max: number, bottomInset = 0) {
    const availableHeight = Math.max(48, height - bottomInset)
    const paddingX = Math.min(width * .18, 84)
    const paddingY = Math.min(70, availableHeight * .18)
    const k = clamp(Math.min((width - 2 * paddingX) / (x2 - x1),
      (availableHeight - 2 * paddingY) / (y2 - y1)), min, max)
    animateTo({ x: width / 2 - (x1 + x2) / 2 * k, y: availableHeight / 2 - (y1 + y2) / 2 * k, k })
  }

  function fitPlaces(places: Place[], bottomInset?: number, min = 1) {
    if (!places.length) { animateTo(initialView); return }
    const points = places.map(place => layout.projection(place.coords)!)
    const x = points.map(point => point[0])
    const y = points.map(point => point[1])
    fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], min, 9, bottomInset)
  }

  useImperativeHandle(props.ref, () => ({
    flyTo: (coords, zoom = 5.8) => focusPoint(layout.projection(coords)!, zoomLevel(zoom)),
    focusProvince: province => {
      const shape = layout.shapes.find(item => item.province === province)!
      fitBounds(shape.bounds, 2.2, 6.5)
    },
    fitPlaces,
    resetView: () => animateTo(initialView),
  }))

  useEffect(() => {
    const element = root.current!
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry.contentRect
      if (rect.width && rect.height) setSize({ width: rect.width, height: rect.height })
    })
    observer.observe(element)
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); window.clearTimeout(provinceClick.current) }
  }, [])

  useEffect(() => {
    cancelAnimationFrame(frame.current)
    updateView(liveView.current)
  }, [updateView])

  useEffect(() => {
    if (!linked) return
    const invert = (x: number, y: number) => layout.projection.invert!([(x - view.x) / view.k, (y - view.y) / view.k])!
    const [west, north] = invert(0, 0)
    const [east, south] = invert(width, height)
    props.onBounds([west, south, east, north])
  }, [linked, width, height, layout, view, props.onBounds])

  useEffect(() => {
    const element = root.current!
    function wheel(event: WheelEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('.map-surface')) return
      event.preventDefault()
      cancelAnimationFrame(frame.current)
      window.clearTimeout(provinceClick.current)
      const old = liveView.current
      const rect = element.getBoundingClientRect()
      const rate = event.deltaMode === 1 ? .033 : .0018
      const k = zoomLevel(old.k * Math.exp(-event.deltaY * rate))
      if (k === old.k) return
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      setHoverProvince(undefined)
      setClusterMenu(undefined)
      updateView(zoomAt(old, k, { x, y }))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [updateView])

  function beginGesture(element: HTMLDivElement) {
    gestureMoved.current = true
    suppressClick.current = true
    window.clearTimeout(provinceClick.current)
    for (const id of pointers.current.keys()) element.setPointerCapture(id)
    setHoverProvince(undefined)
    setClusterMenu(undefined)
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const active = pointers.current
    if (!active.size) {
      gestureMoved.current = false
      suppressClick.current = false
    }
    if (!event.target.closest(event.pointerType === 'touch' ? '.map-surface, .map-float' : '.map-surface')) return
    cancelAnimationFrame(frame.current)
    active.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (active.size >= 2) beginGesture(event.currentTarget)
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = pointers.current
    const previous = active.get(event.pointerId)
    if (!previous) return
    const next = { x: event.clientX, y: event.clientY }
    if (!gestureMoved.current && distance(previous, next) <= 5) return
    if (!gestureMoved.current) beginGesture(event.currentTarget)
    const before = [...active.values()].slice(0, 2)
    active.set(event.pointerId, next)
    const old = liveView.current
    if (before.length === 1) {
      updateView({ x: old.x + next.x - previous.x, y: old.y + next.y - previous.y, k: old.k })
      return
    }
    const after = [...active.values()].slice(0, 2)
    const rect = event.currentTarget.getBoundingClientRect()
    const local = ({ x, y }: Position) => ({ x: x - rect.left, y: y - rect.top })
    const k = zoomLevel(old.k * Math.max(1, distance(after[0], after[1])) / Math.max(1, distance(before[0], before[1])))
    updateView(zoomAt(old, k, local(midpoint(before[0], before[1])), local(midpoint(after[0], after[1]))))
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
  }

  function doubleClick(event: MouseEvent<HTMLDivElement>) {
    if (props.picking || suppressClick.current || !(event.target instanceof Element) || !event.target.closest('.map-surface')) return
    window.clearTimeout(provinceClick.current)
    const rect = event.currentTarget.getBoundingClientRect()
    const old = liveView.current
    animateTo(zoomAt(old, zoomLevel(old.k * 1.85), { x: event.clientX - rect.left, y: event.clientY - rect.top }))
  }

  function zoomBy(multiplier: number) {
    const old = liveView.current
    animateTo(zoomAt(old, zoomLevel(old.k * multiplier), { x: width / 2, y: height * .48 }))
  }

  const regional = directPins || view.k >= 2.2 || Boolean(selectedProvince)
  const screenPoint = (place: Place): Point => {
    const [x, y] = layout.projection(place.coords)!
    return { place, x: x * view.k + view.x, y: y * view.k + view.y }
  }
  const inView = (x: number, y: number) => x >= 0 && y >= 0 && x <= width && y <= height
  const points = regional ? visiblePlaces.map(screenPoint).filter(({ x, y }) => inView(x, y)) : []
  const selectedPoint = selectedPlace && screenPoint(selectedPlace)
  const hoveredPlace = hovered ? visiblePlaces.find(place => place.id === hovered) : undefined
  const hoveredPoint = hoveredPlace && screenPoint(hoveredPlace)
  const priorityPoint = hoveredPoint ?? selectedPoint
  const emphasized = priorityPoint && inView(priorityPoint.x, priorityPoint.y) ? priorityPoint : undefined
  const searchPins = directPins ? layoutSearchPins(points, width, height) : []
  const groups: Point[][] = []
  for (const point of directPins ? [] : points) {
    if (point.place.id === emphasized?.place.id) continue
    const previous = groups.find(([anchor]) => Math.abs(anchor.x - point.x) < 126 && Math.abs(anchor.y - point.y) < 42)
    if (previous) previous.push(point)
    else groups.push([point])
  }
  const linePoints = route.map(({ place, day }) => ({ ...screenPoint(place), day }))
  const distanceLabels: Position[] = []
  const segments = linePoints.slice(1).map((to, index) => {
    const from = linePoints[index]
    const length = distance(from, to)
    const center = midpoint(from, to)
    const bend = Math.min(56, length * .36)
    const label = { x: center.x, y: center.y - bend / 2 }
    const sameDay = from.day === to.day
    const showLabel = sameDay && length >= 82 && inView(label.x - 30, label.y - 11) && inView(label.x + 30, label.y + 11) &&
      !distanceLabels.some(other => Math.abs(other.x - label.x) < 70 && Math.abs(other.y - label.y) < 24) &&
      !linePoints.some(stop => stop !== from && stop !== to && Math.abs(stop.x - label.x) < 55 && Math.abs(stop.y - label.y) < 21)
    if (showLabel) distanceLabels.push(label)
    const d = `M${from.x},${from.y} Q${center.x},${center.y - bend} ${to.x},${to.y}`
    return { d, day: to.day, sameDay, label: showLabel ? label : undefined, from, to }
  })

  const tallies = useMemo(() => {
    const indexed = new Map(provinces.map(province => [province.name, { sights: 0, foods: 0, done: 0, wanted: 0 }]))
    for (const place of allPlaces) {
      const tally = indexed.get(place.province)!
      if (place.type === 'attraction') tally.sights++
      else tally.foods++
      if (visited(place, progress)) tally.done++
      if (favorite(place, progress)) tally.wanted++
    }
    return indexed
  }, [allPlaces, progress])
  const visibility = useMemo(() => {
    const counts = new Map<string, number>()
    for (const place of visiblePlaces) counts.set(place.province, (counts.get(place.province) ?? 0) + 1)
    return counts
  }, [visiblePlaces])
  const totals = [...tallies.values()].map(({ sights, foods }) => sights + foods)
  const lowest = Math.min(...totals)
  const spread = Math.max(1, Math.max(...totals) - lowest)
  const effectiveSeason = season || currentSeason
  const strength = (province: ProvinceMeta) => {
    const tally = tallies.get(province.name)!
    if (paint === 'season') return province.bestSeasons.includes(effectiveSeason) ? 76 : 10
    if (paint === 'footprint') return tally.done ? 90 : tally.wanted ? 46 : 5
    return 20 + 57 * (tally.sights + tally.foods - lowest) / spread
  }

  function pickProvince(event: MouseEvent<SVGPathElement>, province: ProvinceMeta) {
    const mouse = event.detail > 0 && (!('pointerType' in event.nativeEvent) || event.nativeEvent.pointerType === 'mouse')
    if (!mouse) { props.onProvince(province); return }
    window.clearTimeout(provinceClick.current)
    if (event.detail === 1) provinceClick.current = window.setTimeout(() => props.onProvince(province), 300)
  }

  function showProvince(event: { clientX: number; clientY: number }, province: ProvinceMeta) {
    if (props.picking) return
    if (regional || (pointers.current.size && gestureMoved.current)) return
    const rect = root.current!.getBoundingClientRect()
    setHoverProvince({ province, x: event.clientX - rect.left, y: event.clientY - rect.top })
  }

  function renderPin(point: Point, hot = false) {
    const { place, x, y } = point
    return <button key={place.id} type="button" className={'price-pin map-float ' + place.type + (hot ? ' is-hot' : '')}
      style={{ left: x, top: y }} aria-label={'地图地点 ' + place.name}
      onPointerEnter={() => props.onHover(place.id)} onPointerLeave={() => props.onHover('')}
      onFocus={() => props.onHover(place.id)} onBlur={() => props.onHover('')}
      onClick={() => props.onPlace(place)}>
      <ArtworkCover {...place} imageUrl={progress.customImagesById[place.id]} mode={progress.coverMode} eager />
      <span>{place.name}</span><strong>{formatPrice(placeCost(place, props.seasonMode))}</strong>
    </button>
  }

  const labelPositions: { x: number; y: number; width: number }[] = []
  const orderedShapes = [...layout.shapes].sort((a, b) => {
    const area = ({ bounds }: typeof a) => (bounds[1][0] - bounds[0][0]) * (bounds[1][1] - bounds[0][1])
    return area(b) - area(a)
  })

  const labels = regional ? [] : orderedShapes.flatMap(({ province, label }) => {
    const anchorX = label[0] * view.k + view.x
    const anchorY = label[1] * view.k + view.y
    if (!inView(anchorX, anchorY)) return []
    const labelWidth = 13 + 12 * province.shortName.length + (visibility.has(province.name) ? 17 : 0)
    const offsets = width >= 650
      ? [[0, 0], [29, -20], [-25, 22], [36, 20], [-37, -20], [57, -5], [-59, -4], [3, 37]]
      : [[0, 0]]
    for (const [dx, dy] of offsets) {
      const x = anchorX + dx
      const y = anchorY + dy
      if (x < labelWidth / 2 || x > width - labelWidth / 2 || y < 15 || y > height - 15 ||
        labelPositions.some(point => Math.abs(point.x - x) < (point.width + labelWidth) / 2 + 3 &&
          Math.abs(point.y - y) < 21)) continue
      labelPositions.push({ x, y, width: labelWidth })
      return [{ province, x, y, anchorX, anchorY, displaced: dx !== 0 || dy !== 0 }]
    }
    return []
  })

  const markerObstacles = [
    ...groups.map(([anchor, ...nearby]) => ({ ...anchor, halfWidth: nearby.length ? 17 : 63, halfHeight: 17 })),
    ...searchPins.map(point => ({ ...point, halfWidth: 63, halfHeight: 16 })),
    ...labelPositions.map(label => ({ ...label, halfWidth: label.width / 2, halfHeight: 11 })),
    ...distanceLabels.map(label => ({ ...label, halfWidth: 30, halfHeight: 9 })),
  ]
  if (emphasized) markerObstacles.push({ ...emphasized, halfWidth: 63, halfHeight: 16 })
  const routeBadges = linePoints.map((stop, index) => {
    if (!inView(stop.x, stop.y)) return undefined
    const halfWidth = index >= 99 ? 14 : 11
    const halfHeight = 11
    const offsets = [[-15, -31], [15, -31], [-15, 31], [15, 31], [-42, -29], [42, -29], [0, -52], [0, 52]]
    const free = offsets.map(([dx, dy]) => ({ x: stop.x + dx, y: stop.y + dy })).find(position =>
      inView(position.x - halfWidth, position.y - halfHeight) && inView(position.x + halfWidth, position.y + halfHeight) &&
      markerObstacles.every(obstacle => Math.abs(position.x - obstacle.x) >= halfWidth + obstacle.halfWidth ||
        Math.abs(position.y - obstacle.y) >= halfHeight + obstacle.halfHeight))
    const position = free ?? { x: clamp(stop.x - 15, halfWidth, width - halfWidth),
      y: clamp(stop.y - 31, halfHeight, height - halfHeight) }
    markerObstacles.push({ ...position, halfWidth, halfHeight })
    return { ...stop, ...position }
  })

  return <div className={'map-board' + (props.picking ? ' is-picking' : '')} ref={root} aria-label="中国旅行地图"
    onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
    onLostPointerCapture={event => { if (event.target === event.currentTarget) endDrag(event) }}
    onPointerLeave={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) endDrag(event)
      setHoverProvince(undefined)
    }}
    onClickCapture={event => {
      if (!(event.target instanceof Element)) return
      if (event.detail > 0 && suppressClick.current && event.target.closest('.map-surface, .map-float, .map-inset')) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const inset = event.target.closest('.map-inset svg')
      if (props.picking && event.detail > 0 && (inset || event.target.closest('.map-surface'))) {
        event.preventDefault()
        event.stopPropagation()
        const rect = (inset ?? event.currentTarget).getBoundingClientRect()
        const x = event.clientX - rect.left
        const y = event.clientY - rect.top
        const current = liveView.current
        const result = inset ? insetProjection.invert!([x * 112 / rect.width, y * 105 / rect.height])
          : layout.projection.invert!([(x - current.x) / current.k, (y - current.y) / current.k])
        if (!result || !validCoords(result)) { setPickWarning(true); return }
        const coords: Coordinates = [Number(result[0].toFixed(3)), Number(result[1].toFixed(3))]
        setPickWarning(false)
        props.onPick({ coords, province: provinceAt(result).name })
      }
    }}
    onDoubleClick={doubleClick}>
    {props.picking && <div className="map-pick-banner">
      <span role="status">{pickWarning ? '请在中国地图范围内拾取位置' : '点击地图拾取位置（可先缩放拖拽）'}</span>
      <button type="button" className="quiet-button" onClick={() => {
        setPickWarning(false)
        props.onCancelPick()
      }}>取消取点</button>
    </div>}
    <svg className="map-surface" width={width} height={height} aria-label="中国省级行政区地图">
      <g transform={'translate(' + view.x + ' ' + view.y + ') scale(' + view.k + ')'}>
        <path d={layout.graticule} className="map-grid" />
        {layout.shapes.map(({ province, d }) => <path key={province.adcode} role="button" tabIndex={regional || props.picking ? -1 : 0}
          aria-label={'聚焦' + province.name} data-province={province.name} d={d}
          className={'map-province ' + (province.name === selectedProvince ? 'is-selected' : '')}
          style={{ fill: 'color-mix(in srgb, var(--map-active) ' + strength(province) + '%, var(--map-land))',
            opacity: selectedProvince && selectedProvince !== province.name ? .55 : !visibility.has(province.name) ? .62 : 1 }}
          onPointerMove={event => showProvince(event, province)}
          onPointerLeave={() => setHoverProvince(undefined)}
          onClick={event => pickProvince(event, province)}
          onKeyDown={event => {
            if (!props.picking && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); props.onProvince(province) }
          }} />)}
      </g>
      {labels.filter(label => label.displaced).map(({ province, x, y, anchorX, anchorY }) =>
        <line key={province.adcode} className="province-leader" x1={anchorX} y1={anchorY} x2={x} y2={y} />)}
      {segments.map(({ d, day, sameDay }, index) => <path key={index} className="map-route-line" d={d}
        data-day={day} data-color={Math.min(day, 5)} data-transfer={!sameDay || undefined} />)}
      {segments.map(({ label, from, to }, index) => label && <text key={index} className="map-route-distance"
        x={label.x} y={label.y} textAnchor="middle" dominantBaseline="central">
        {Math.round(haversine(from.place.coords, to.place.coords))} km
      </text>)}
    </svg>

    <div className="map-heading">
      <p><span />{selectedProvince || (regional ? '区域探索' : '中国旅行与美食地图')}</p>
      <h1>{selectedProvince ? '到这里逛吃' : '山河寻味'}</h1>
      <small>{regional ? '选一处地点，查看价格与攻略' : '轻点省份，找下一站的风景与味道'}</small>
    </div>
    <div className="map-tools" aria-label="地图工具">
      <button className="icon-button" aria-label="放大地图" title="放大地图" onClick={() => zoomBy(1.5)}><Plus size={17} /></button>
      <button className="icon-button" aria-label="缩小地图" title="缩小地图" onClick={() => zoomBy(1 / 1.5)}><Minus size={17} /></button>
      <button className="icon-button" aria-label="重置全国" title="重置全国" onClick={() => {
        props.onReset()
      }}><Crosshair size={17} /></button>
      <button className="icon-button" aria-label="视野联动筛选" title="视野联动筛选" aria-pressed={linked}
        onClick={() => props.onLink(!linked)}><Focus size={17} /></button>
    </div>
    <div className="map-paint">
      <select aria-label="地图着色" value={paint} onChange={event => setPaint(event.target.value as Paint)}>
        {Object.entries(paintLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select>
      {paint === 'season' && <small>{effectiveSeason}季</small>}
    </div>
    {labels.map(({ province, x, y }) => {
      const tally = tallies.get(province.name)!
      return <button key={province.adcode} className="province-badge map-float" style={{ left: x, top: y }}
        aria-label={province.name + ' · ' + tally.sights + '景 ' + tally.foods + '味'}
        onPointerMove={event => showProvince(event, province)} onPointerLeave={() => setHoverProvince(undefined)}
        onClick={() => props.onProvince(province)}>
        {province.shortName}{visibility.has(province.name) && <b>{visibility.get(province.name)}</b>}
      </button>
    })}
    {groups.map(group => {
      const point = group[0]
      if (group.length === 1) return renderPin(point)
      return <button key={point.place.id} className="cluster map-float" style={{ left: point.x, top: point.y }}
        aria-label={'展开 ' + group.length + ' 个地点'} onClick={() => {
          const closeTogether = group.every(({ place }, index) =>
            group.slice(index + 1).every(other => haversine(place.coords, other.place.coords) < 25))
          if (view.k >= 4.2 || closeTogether) setClusterMenu(new Set(group.map(point => point.place.id)))
          else fitPlaces(group.map(item => item.place), 0, Math.min(4.2, view.k * 1.45))
        }}>{group.length}</button>
    })}
    {searchPins.map(point => renderPin(point, point.place.id === emphasized?.place.id))}
    {emphasized && !searchPins.some(point => point.place.id === emphasized.place.id) && renderPin(emphasized, true)}
    {routeBadges.map((stop, index) => stop && <button key={index} className="route-number map-float"
      data-color={Math.min(stop.day, 5)} style={{ left: stop.x, top: stop.y }}
      aria-label={'行程第 ' + (index + 1) + ' 站 ' + stop.place.name}
      onClick={() => props.onPlace(stop.place)}>{index + 1}</button>)}
    {hoverProvince && <div role="tooltip" className="province-tooltip" style={{
      left: Math.max(8, Math.min(width - 238, hoverProvince.x + 13)),
      top: Math.max(8, Math.min(height - 132, hoverProvince.y + 13)),
    }}>
      <strong>{hoverProvince.province.name}</strong><p>{hoverProvince.province.summary}</p>
      <small>{tallies.get(hoverProvince.province.name)!.sights} 景 · {tallies.get(hoverProvince.province.name)!.foods} 味 · 已打卡 {tallies.get(hoverProvince.province.name)!.done}</small>
    </div>}
    {menuPlaces.length > 0 && <div className="cluster-menu" role="region" aria-label="聚合地点">
      <div className="section-row"><strong>这一带的地点</strong><button className="icon-button" aria-label="关闭聚合地点" onClick={() => setClusterMenu(undefined)}><X size={16} /></button></div>
      {menuPlaces.map(place => <div key={place.id} className={'cluster-item ' + place.type}>
        <button type="button" className="cluster-place" onClick={() => {
          setClusterMenu(undefined)
          props.onPlace(place)
        }}>
          <ArtworkCover {...place} imageUrl={progress.customImagesById[place.id]} mode={progress.coverMode} eager />
          <span><strong>{place.name}</strong><small>{place.type === 'attraction' ? '景点' : '美食'} · {formatPrice(placeCost(place, props.seasonMode))}</small></span>
        </button>
        <button type="button" className="quiet-button cluster-trip" aria-label={place.name + '加入行程'}
          disabled={props.tripIds.has(place.id)} onClick={() => props.onTrip(place)}>
          {props.tripIds.has(place.id) ? '已加入' : '+ 行程'}
        </button>
      </div>)}
    </div>}
    {props.previewName && <div className="route-preview"><span>路线预览 · {props.previewName}</span>
      <button className="icon-button" aria-label="关闭路线预览" onClick={props.onClearPreview}><X size={15} /></button></div>}
    <div className="map-inset">
      <svg viewBox="0 0 112 105" aria-label="南海诸岛及九段线">
        <path className="inset-land" d={insetLand} /><path className="inset-line" d={insetLine} />
      </svg>
      <span>南海诸岛及九段线</span>
    </div>
    <div className="map-credit"><span>地图数据 · DataV</span><a href={mediaCredits}>图片来源</a></div>
  </div>
}

