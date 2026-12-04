import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { PointerEvent, Ref } from 'react'
import { geoGraticule, geoMercator, geoPath } from 'd3-geo'
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { Crosshair, Focus, Minus, Plus, X } from 'lucide-react'
import { chinaGeo, provinces } from '../data'
import type { ChinaGeoProperties } from '../data'
import type { AtlasProgress, Coordinates, Place, ProvinceMeta, Season } from '../types/atlas'
import { favorite, visited, currentSeason } from '../utils/filter'
import type { ViewportBounds } from '../utils/filter'
import { formatPrice, placeCost } from '../utils/trip'
import { ArtworkCover } from './ArtworkCover'

type MapFeature = Feature<Polygon | MultiPolygon, ChinaGeoProperties>
type View = { x: number; y: number; k: number }
type Point = { x: number; y: number; place: Place }
type Paint = 'density' | 'season' | 'footprint'
const initialView: View = { x: 0, y: 0, k: 1 }
const zoomLevel = (k: number) => Math.min(12, Math.max(1, k))
const paintLabels: Record<Paint, string> = { density: '景食热度', season: '当季推荐', footprint: '我的足迹' }

// GeoJSON exterior rings use the opposite winding from D3's spherical renderer.
const rewound: MapFeature[] = chinaGeo.features.map(feature => ({
  ...feature, geometry: feature.geometry.type === 'Polygon'
    ? { type: 'Polygon', coordinates: feature.geometry.coordinates.map(ring => [...ring].reverse()) }
    : { type: 'MultiPolygon', coordinates: feature.geometry.coordinates.map(polygon => polygon.map(ring => [...ring].reverse())) },
}))
const mainland: FeatureCollection<Polygon | MultiPolygon, ChinaGeoProperties> = {
  type: 'FeatureCollection', features: rewound.filter(feature => typeof feature.properties.adcode === 'number').map(feature => {
    if (feature.geometry.type === 'MultiPolygon') {
      return { ...feature, geometry: { type: 'MultiPolygon', coordinates: feature.geometry.coordinates
        .filter(polygon => polygon[0][0][1] >= 17) } }
    }
    return feature
  }),
}
const insetProjection = geoMercator().center([114.5, 14.3]).translate([56, 54]).scale(231).clipExtent([[0, 0], [112, 105]])
const insetPath = geoPath(insetProjection)
const insetLand = rewound.filter(feature => typeof feature.properties.adcode === 'number').map(feature => insetPath(feature)).filter(Boolean).join('')
const insetLine = insetPath(rewound.find(feature => feature.properties.adcode === '100000_JD')!) ?? ''
const grid = geoGraticule().extent([[70, 15], [137, 55]]).step([5, 5])()

export interface AtlasMapHandle {
  flyTo(coords: Coordinates, zoom?: number): void
  focusProvince(province: ProvinceMeta): void
  fitPlaces(places: Place[]): void
  resetView(): void
}

interface Props {
  ref: Ref<AtlasMapHandle>
  allPlaces: Place[]
  visiblePlaces: Place[]
  selectedProvince: string
  selectedPlace?: Place
  season: Season | ''
  progress: AtlasProgress
  hovered: string
  route: Place[]
  previewName: string
  onClearPreview(): void
  linked: boolean
  onLink(linked: boolean): void
  onBounds(bounds: ViewportBounds): void
  onProvince(province: ProvinceMeta): void
  onReset(): void
  onHover(id: string): void
  onPlace(place: Place): void
}

export function ChinaAtlasMap(props: Props) {
  const { allPlaces, visiblePlaces, selectedProvince, selectedPlace, season, progress, hovered, route, linked } = props
  const [view, setView] = useState(initialView)
  const liveView = useRef(initialView)
  const [size, setSize] = useState({ width: 980, height: 730 })
  const [paint, setPaint] = useState<Paint>('density')
  const [hoverProvince, setHoverProvince] = useState<{ province: ProvinceMeta; x: number; y: number }>()
  const [clusterMenu, setClusterMenu] = useState<Point[]>()
  const root = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const drag = useRef<{ id: number; x: number; y: number; start: View; moved: boolean } | undefined>(undefined)
  const suppressClick = useRef(false)
  const { width, height } = size
  const layout = useMemo(() => {
    const gutter = width < 600 ? 12 : 48
    const top = width < 600 ? 85 : 104
    const bottom = Math.max(top + 70, height - (width < 600 ? 135 : 112))
    const projection = geoMercator().fitExtent([[gutter, top], [width - gutter, bottom]], mainland)
    const draw = geoPath(projection)
    return {
      projection, graticule: draw(grid) ?? '',
      shapes: mainland.features.map(feature => ({
        province: provinces.find(province => province.adcode === feature.properties.adcode)!,
        d: draw(feature) ?? '', bounds: draw.bounds(feature),
        label: projection(feature.properties.centroid ?? feature.properties.center!)!,
      })),
    }
  }, [width, height])

  const updateView = (next: View) => {
    liveView.current = next
    setView(next)
  }

  function animateTo(target: View) {
    cancelAnimationFrame(frame.current)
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

  function fitBounds([[x1, y1], [x2, y2]]: number[][], min: number, max: number) {
    const k = Math.min(max, Math.max(min, Math.min(width * .64 / (x2 - x1), height * .52 / (y2 - y1))))
    focusPoint([(x1 + x2) / 2, (y1 + y2) / 2], k)
  }

  useImperativeHandle(props.ref, () => ({
    flyTo: (coords, zoom = 5.8) => focusPoint(layout.projection(coords)!, zoomLevel(zoom)),
    focusProvince: province => {
      const shape = layout.shapes.find(item => item.province === province)!
      fitBounds(shape.bounds, 2.2, 6.5)
    },
    fitPlaces: places => {
      if (!places.length) { animateTo(initialView); return }
      const points = places.map(place => layout.projection(place.coords)!)
      const x = points.map(point => point[0])
      const y = points.map(point => point[1])
      fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], 1, 9)
    },
    resetView: () => animateTo(initialView),
  }))

  useEffect(() => {
    const element = root.current!
    const observer = new ResizeObserver(([entry]) => {
      const rect = entry.contentRect
      if (rect.width && rect.height) setSize({ width: rect.width, height: rect.height })
    })
    observer.observe(element)
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current) }
  }, [])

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
      const old = liveView.current
      const rect = element.getBoundingClientRect()
      const rate = event.deltaMode === 1 ? .033 : .0018
      const k = zoomLevel(old.k * Math.exp(-event.deltaY * rate))
      if (k === old.k) return
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      setHoverProvince(undefined)
      setClusterMenu(undefined)
      updateView({ x: x - (x - old.x) * k / old.k, y: y - (y - old.y) * k / old.k, k })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [])

  function startDrag(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    cancelAnimationFrame(frame.current)
    suppressClick.current = false
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: liveView.current, moved: false }
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    const dx = event.clientX - current.x
    const dy = event.clientY - current.y
    if (Math.hypot(dx, dy) <= 5 && !current.moved) return
    if (!current.moved) {
      current.moved = true
      suppressClick.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setHoverProvince(undefined)
      setClusterMenu(undefined)
    }
    updateView({ x: current.start.x + dx, y: current.start.y + dy, k: current.start.k })
  }

  function zoomBy(multiplier: number) {
    const k = zoomLevel(view.k * multiplier)
    const x = width / 2
    const y = height * .48
    animateTo({ x: x - (x - view.x) * k / view.k, y: y - (y - view.y) * k / view.k, k })
  }

  const regional = view.k >= 2.2 || Boolean(selectedProvince)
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
  const groups: Point[][] = []
  for (const point of points) {
    if (point.place.id === emphasized?.place.id) continue
    const previous = groups.find(([anchor]) => Math.abs(anchor.x - point.x) < 126 && Math.abs(anchor.y - point.y) < 42)
    if (previous) previous.push(point)
    else groups.push([point])
  }
  const linePoints = route.map(screenPoint)
  const line = linePoints.slice(1).map(({ x, y }, index) => {
    const from = linePoints[index]
    const bend = Math.min(56, Math.hypot(x - from.x, y - from.y) * .22)
    return 'M' + from.x + ',' + from.y + ' Q' + (from.x + x) / 2 + ',' + ((from.y + y) / 2 - bend) + ' ' + x + ',' + y
  }).join(' ')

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

  function pickProvince(province: ProvinceMeta) {
    if (suppressClick.current) { suppressClick.current = false; return }
    props.onProvince(province)
  }

  function showProvince(event: { clientX: number; clientY: number }, province: ProvinceMeta) {
    if (regional || drag.current?.moved) return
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
      <span>{place.name}</span><strong>{formatPrice(placeCost(place))}</strong>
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

  return <div className="map-board" ref={root} aria-label="中国旅行地图">
    <svg className="map-surface" width={width} height={height} aria-label="中国省级行政区地图"
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { drag.current = undefined }}
      onPointerCancel={() => { drag.current = undefined }} onPointerLeave={() => {
        if (!drag.current?.moved) drag.current = undefined
        setHoverProvince(undefined)
      }}>
      <g transform={'translate(' + view.x + ' ' + view.y + ') scale(' + view.k + ')'}>
        <path d={layout.graticule} className="map-grid" />
        {layout.shapes.map(({ province, d }) => <path key={province.adcode} role="button" tabIndex={regional ? -1 : 0}
          aria-label={'聚焦' + province.name} data-province={province.name} d={d}
          className={'map-province ' + (province.name === selectedProvince ? 'is-selected' : '')}
          style={{ fill: 'color-mix(in srgb, var(--map-active) ' + strength(province) + '%, var(--map-land))',
            opacity: selectedProvince && selectedProvince !== province.name ? .55 : !visibility.has(province.name) ? .62 : 1 }}
          onPointerMove={event => showProvince(event, province)}
          onPointerLeave={() => setHoverProvince(undefined)}
          onClick={() => pickProvince(province)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); props.onProvince(province) }
          }} />)}
      </g>
      {labels.filter(label => label.displaced).map(({ province, x, y, anchorX, anchorY }) =>
        <line key={province.adcode} className="province-leader" x1={anchorX} y1={anchorY} x2={x} y2={y} />)}
      {line && <path className="map-route-line" d={line} />}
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
          const coords = layout.projection.invert!([(point.x - view.x) / view.k, (point.y - view.y) / view.k])!
          if (view.k < 11.9) focusPoint(layout.projection(coords)!, zoomLevel(view.k * 1.8))
          else setClusterMenu(group)
        }}>{group.length}</button>
    })}
    {emphasized && renderPin(emphasized, true)}
    {linePoints.map(({ x, y, place }, index) => inView(x, y) && <button key={index} className="route-number map-float"
      style={{ left: x + 11, top: y + 11 }} aria-label={'行程第 ' + (index + 1) + ' 站 ' + place.name}
      onClick={() => props.onPlace(place)}>{index + 1}</button>)}
    {hoverProvince && <div role="tooltip" className="province-tooltip" style={{
      left: Math.max(8, Math.min(width - 238, hoverProvince.x + 13)),
      top: Math.max(8, Math.min(height - 132, hoverProvince.y + 13)),
    }}>
      <strong>{hoverProvince.province.name}</strong><p>{hoverProvince.province.summary}</p>
      <small>{tallies.get(hoverProvince.province.name)!.sights} 景 · {tallies.get(hoverProvince.province.name)!.foods} 味 · 已打卡 {tallies.get(hoverProvince.province.name)!.done}</small>
    </div>}
    {clusterMenu && <div className="cluster-menu">
      <div className="section-row"><strong>这一带的地点</strong><button className="icon-button" aria-label="关闭聚合地点" onClick={() => setClusterMenu(undefined)}><X size={16} /></button></div>
      {clusterMenu.map(({ place }) => <button key={place.id} onClick={() => {
        setClusterMenu(undefined)
        props.onPlace(place)
      }}>{place.name} · {formatPrice(placeCost(place))}</button>)}
    </div>}
    {props.previewName && <div className="route-preview"><span>路线预览 · {props.previewName}</span>
      <button className="icon-button" aria-label="关闭路线预览" onClick={props.onClearPreview}><X size={15} /></button></div>}
    <div className="map-inset">
      <svg viewBox="0 0 112 105" aria-label="南海诸岛及九段线">
        <path className="inset-land" d={insetLand} /><path className="inset-line" d={insetLine} />
      </svg>
      <span>南海诸岛及九段线</span>
    </div>
    <div className="map-credit"><span>地图数据 · DataV</span><a href="./media/credits.json">图片来源</a></div>
  </div>
}

