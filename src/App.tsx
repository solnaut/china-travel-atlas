import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Columns3, PanelsTopLeft } from 'lucide-react'
import { AddPlaceModal } from './components/AddPlaceModal'
import type { MapPick } from './components/AddPlaceModal'
import { AppUpdater } from './components/AppUpdater'
import { BlindBoxToast } from './components/BlindBoxToast'
import { ChinaAtlasMap } from './components/ChinaAtlasMap'
import type { AtlasMapHandle } from './components/ChinaAtlasMap'
import { CompareModal } from './components/CompareModal'
import { CuratedRoutesModal } from './components/CuratedRoutesModal'
import { ExploreSidebar } from './components/ExploreSidebar'
import { FootprintModal } from './components/FootprintModal'
import { PlaceDetailDrawer } from './components/PlaceDetailDrawer'
import { TopBar } from './components/TopBar'
import { PrintableTrip, TripDock } from './components/TripDock'
import { curatedRoutes } from './data'
import { useAtlasStore } from './store/useAtlasStore'
import type { AtlasProgress, CuratedRoute, CustomPlaceRecord, Place, SavedTrip } from './types/atlas'
import { defaultPlaces, emptyFilters, filterPlaces, mergePlaces, provinceByName } from './utils/filter'
import type { Filters, ViewportBounds } from './utils/filter'
import { nearbyPlaces } from './utils/geo'
import { cloneRoute, newTrip } from './utils/trip'

type Modal = 'routes' | 'add' | 'footprint' | 'compare'
type ListKey = 'visitedAttractionIds' | 'tastedFoodIds' | 'favoriteAttractionIds' | 'favoriteFoodIds'
const defaultPlaceIds = new Set(defaultPlaces.map(place => place.id))

export default function App() {
  const { progress, update, storageError, recovery, restore } = useAtlasStore()
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [linked, setLinked] = useState(false)
  const [listHover, setListHover] = useState('')
  const [pinHover, setPinHover] = useState('')
  const [detailStack, setDetailStack] = useState<string[]>([])
  const [locatedId, setLocatedId] = useState('')
  const [modal, setModal] = useState<Modal>()
  const [editing, setEditing] = useState<CustomPlaceRecord>()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<MapPick>()
  const [compareIds, setCompareIds] = useState<string[]>([])
  const [preview, setPreview] = useState<CuratedRoute>()
  const [tripOpen, setTripOpen] = useState(false)
  const [mobileList, setMobileList] = useState(false)
  const [toast, setToast] = useState<{ message: string; blind: boolean }>()
  const timer = useRef<number | undefined>(undefined)
  const map = useRef<AtlasMapHandle>(null)
  const mapStage = useRef<HTMLDivElement>(null)
  const dock = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const fittedTrip = useRef('')

  useEffect(() => () => window.clearTimeout(timer.current), [])
  const places = useMemo(() => mergePlaces(progress.customPlaces), [progress.customPlaces])
  const placeIndex = useMemo(() => new Map(places.map(place => [place.id, place])), [places])
  const comparePlaces = compareIds.flatMap(id => {
    const place = placeIndex.get(id)
    return place ? [place] : []
  })
  const activeTrip = progress.savedTrips.find(trip => trip.id === progress.activeTripId) ?? progress.savedTrips[0]
  const seasonMode = activeTrip.seasonMode ?? 'peak'
  const visible = useMemo(() => filterPlaces(places, filters, progress, seasonMode), [places, filters, progress, seasonMode])
  const suggestions = useMemo(() => {
    if (!filters.query.trim()) return []
    return filterPlaces(places, { ...emptyFilters, query: filters.query }, progress, seasonMode).slice(0, 6)
  }, [places, filters.query, progress, seasonMode])
  const sights = places.filter(place => place.type === 'attraction').length
  const tripIds = new Set(activeTrip.stops.map(stop => stop.placeId))
  const selected = detailStack.at(-1) ?? ''
  const detail = placeIndex.get(selected)
  const routeStops = (route: CuratedRoute) => route.stops.flatMap(stop => {
    const place = placeIndex.get(stop.id)
    return place ? [{ place, day: stop.day }] : []
  })
  const activeRoute = useMemo(() => [...activeTrip.stops].sort((a, b) => a.day - b.day)
    .flatMap(stop => {
      const place = placeIndex.get(stop.placeId)
      return place ? [{ place, day: stop.day }] : []
    }), [activeTrip.stops, placeIndex])
  const displayedRoute = preview ? routeStops(preview) : activeRoute
  const onBounds = useCallback((bounds: ViewportBounds) => {
    setFilters(current => ({ ...current, bounds }))
  }, [])

  function bottomInset() {
    if (!dock.current || !mapStage.current) return 0
    return Math.max(0, mapStage.current.getBoundingClientRect().bottom - dock.current.getBoundingClientRect().top)
  }

  useEffect(() => {
    if (!tripOpen || !activeRoute.length) { fittedTrip.current = ''; return }
    const signature = JSON.stringify([activeTrip.id, activeRoute.map(({ place }) => place.coords)])
    if (fittedTrip.current === signature) return
    fittedTrip.current = signature
    map.current?.fitPlaces(activeRoute.map(({ place }) => place), bottomInset())
  }, [tripOpen, activeTrip.id, activeRoute])

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === '/' && !modal && !picking && !(event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select')))) {
        event.preventDefault()
        search.current?.focus()
      }
      if (event.key !== 'Escape' || event.repeat) return
      if (picking) setPicking(false)
      else if (modal) setModal(undefined)
      else if (detailStack.length) setDetailStack([])
      else if (tripOpen) setTripOpen(false)
      else if (mobileList) setMobileList(false)
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [picking, modal, detailStack.length, tripOpen, mobileList])

  function notify(message: string, blind = false) {
    window.clearTimeout(timer.current)
    setToast({ message, blind })
    timer.current = window.setTimeout(() => setToast(undefined), blind ? 6300 : 4800)
  }

  function adjustFilters(next: Partial<Filters>) {
    setFilters(current => ({ ...current, ...next }))
    setLocatedId('')
    setListHover('')
    setPinHover('')
  }

  function home() {
    setFilters(emptyFilters)
    setLocatedId('')
    setDetailStack([])
    setPreview(undefined)
    setListHover('')
    setPinHover('')
    map.current?.resetView()
  }

  function focusProvince(name: string) {
    adjustFilters({ province: name })
    setDetailStack([])
    setPreview(undefined)
    const province = provinceByName.get(name)
    if (province) map.current?.focusProvince(province)
    else map.current?.resetView()
  }

  function openPlace(place: Place, fly = false, keepHistory = false) {
    setMobileList(false)
    setLocatedId('')
    setDetailStack(current => keepHistory
      ? (current.at(-1) === place.id ? current : [...current, place.id].slice(-25))
      : [place.id])
    if (fly) map.current?.flyTo(place.coords)
  }

  function chooseSearch(place: Place) {
    setFilters({ ...emptyFilters, query: place.name })
    setPreview(undefined)
    openPlace(place, true)
  }

  function handleSearch(query: string) {
    const normalize = (value: string) => value.trim().normalize('NFKC').toLowerCase()
    const term = normalize(query)
    const byName = term ? places.filter(place => normalize(place.name) === term) : []
    const exact = byName.length || !term ? byName : places.filter(place =>
      normalize(place.wikiTitle) === term || (place.wikiTitleEn && normalize(place.wikiTitleEn) === term))
    if (exact.length === 1) { chooseSearch(exact[0]); return }
    const next = { query: query.trim(), province: '', bounds: undefined }
    adjustFilters(next)
    setDetailStack([])
    setPreview(undefined)
    const matches = term ? filterPlaces(places, { ...filters, ...next }, progress, seasonMode) : []
    if (matches.length > 0 && matches.length <= 24) map.current?.fitPlaces(matches, tripOpen ? bottomInset() : 0)
    else map.current?.resetView()
  }

  function blindBox() {
    if (!visible.length) { notify('当前筛选下没有地点，换个条件再试试。', true); return }
    const options = visible.filter(place => place.id !== selected)
    const place = options.length ? options[Math.floor(Math.random() * options.length)] : visible[0]
    const pairing = nearbyPlaces(place, places).find(item => item.place.type !== place.type && item.place.city === place.city)
    openPlace(place, true)
    notify('飞往' + place.city + ' · ' + place.name + (pairing ? '，还可顺路去 ' + pairing.place.name : ''), true)
  }

  function toggleList(key: ListKey, place: Place) {
    update(current => ({
      ...current, [key]: current[key].includes(place.id)
        ? current[key].filter(id => id !== place.id) : [...current[key], place.id],
    }))
  }

  function editTrip(trip: SavedTrip) {
    update(current => ({
      ...current, savedTrips: current.savedTrips.map(item => item.id === trip.id ? { ...trip, updatedAt: new Date().toISOString() } : item),
    }))
  }

  function insertTrip(trip: SavedTrip) {
    update(current => ({ ...current, activeTripId: trip.id, savedTrips: [...current.savedTrips, trip] }))
    setPreview(undefined)
  }

  function toggleTrip(place: Place) {
    const stopId = crypto.randomUUID()
    const updatedAt = new Date().toISOString()
    update(current => ({
      ...current, savedTrips: current.savedTrips.map(trip => {
        if (trip.id !== current.activeTripId) return trip
        const exists = trip.stops.some(stop => stop.placeId === place.id)
        const lastDay = Math.max(1, ...trip.stops.map(stop => stop.day))
        return { ...trip, updatedAt, stops: exists ? trip.stops.filter(stop => stop.placeId !== place.id) :
          [...trip.stops, { id: stopId, type: place.type, placeId: place.id, day: lastDay, note: '' }] }
      }),
    }))
    if (!tripIds.has(place.id)) notify('已加入「' + activeTrip.name + '」')
    setPreview(undefined)
  }

  function deleteTrip() {
    const fallback = newTrip()
    update(current => {
      const remaining = current.savedTrips.filter(trip => trip.id !== current.activeTripId)
      const trips = remaining.length ? remaining : [fallback]
      return { ...current, savedTrips: trips, activeTripId: trips[0].id }
    })
  }

  function setImage(id: string, image: string) {
    update(current => {
      if (!defaultPlaceIds.has(id) && !current.customPlaces.some(place => place.id === id)) return current
      const customImagesById = { ...current.customImagesById }
      if (image) customImagesById[id] = image
      else delete customImagesById[id]
      return { ...current, customImagesById }
    })
  }

  function openAdd(record?: CustomPlaceRecord) {
    setEditing(record)
    setPicked(undefined)
    setPicking(false)
    setModal('add')
  }

  function deletePlace(place: Place) {
    if (!window.confirm('删除「' + place.name + '」及其照片、笔记、打卡和行程站点？')) return
    const remove = (ids: string[]) => ids.filter(id => id !== place.id)
    update(current => {
      const notesById = { ...current.notesById }
      const customImagesById = { ...current.customImagesById }
      delete notesById[place.id]
      delete customImagesById[place.id]
      return {
        ...current, notesById, customImagesById,
        customPlaces: current.customPlaces.filter(item => item.id !== place.id),
        visitedAttractionIds: remove(current.visitedAttractionIds), tastedFoodIds: remove(current.tastedFoodIds),
        favoriteAttractionIds: remove(current.favoriteAttractionIds), favoriteFoodIds: remove(current.favoriteFoodIds),
        savedTrips: current.savedTrips.map(trip => ({
          ...trip, stops: trip.stops.filter(stop => stop.placeId !== place.id),
          customPlaces: trip.customPlaces.filter(item => item.id !== place.id),
        })),
      }
    })
    setCompareIds(remove)
    setDetailStack([])
    setLocatedId('')
    adjustFilters({ query: '' })
    notify('已删除「' + place.name + '」')
  }

  function savePlace(record: CustomPlaceRecord, image: string) {
    update(current => {
      const existing = current.customPlaces.find(place => place.id === record.id)
      const next = {
        ...current, customPlaces: existing
          ? current.customPlaces.map(item => item.id === record.id ? record : item)
          : [...current.customPlaces, record],
        customImagesById: image ? { ...current.customImagesById, [record.id]: image } : current.customImagesById,
      }
      if (!existing || existing.type === record.type) return next
      function transfer(sights: string[], foods: string[]) {
        const marked = sights.includes(record.id) || foods.includes(record.id)
        const without = (ids: string[]) => ids.filter(id => id !== record.id)
        return record.type === 'attraction'
          ? [[...without(sights), ...(marked ? [record.id] : [])], without(foods)]
          : [without(sights), [...without(foods), ...(marked ? [record.id] : [])]]
      }
      const [visitedAttractionIds, tastedFoodIds] = transfer(current.visitedAttractionIds, current.tastedFoodIds)
      const [favoriteAttractionIds, favoriteFoodIds] = transfer(current.favoriteAttractionIds, current.favoriteFoodIds)
      return {
        ...next, visitedAttractionIds, tastedFoodIds, favoriteAttractionIds, favoriteFoodIds,
        savedTrips: current.savedTrips.map(trip => ({
          ...trip, stops: trip.stops.map(stop => stop.placeId === record.id ? { ...stop, type: record.type } : stop),
        })),
      }
    })
    setModal(undefined)
    setFilters({ ...emptyFilters, province: record.province, query: record.name })
    setPreview(undefined)
    setMobileList(false)
    setDetailStack([record.id])
    map.current?.flyTo(record.coords)
    notify((editing ? '已更新「' : '已收录「') + record.name + '」')
  }

  function toggleCompare(place: Place) {
    if (compareIds.includes(place.id)) setCompareIds(current => current.filter(id => id !== place.id))
    else if (compareIds.length >= 3) notify('最多对比 3 处，移出一处后可继续添加。')
    else setCompareIds(current => [...current, place.id])
  }

  const placeActions = {
    progress, tripIds, compareIds, seasonMode,
    onFavorite: (place: Place) => toggleList(place.type === 'attraction' ? 'favoriteAttractionIds' : 'favoriteFoodIds', place),
    onVisited: (place: Place) => toggleList(place.type === 'attraction' ? 'visitedAttractionIds' : 'tastedFoodIds', place),
    onTrip: toggleTrip,
    onCompare: toggleCompare,
  }
  const setPreference = (preference: Partial<Pick<AtlasProgress, 'theme' | 'coverMode'>>) =>
    update(current => ({ ...current, ...preference }))

  return <>
    <div className="atlas" data-theme={progress.theme}>
      <TopBar searchRef={search} suspended={picking} progress={progress} counts={{ sights, foods: places.length - sights }} query={filters.query}
        routes={curatedRoutes.length} suggestions={suggestions} onQuery={query => adjustFilters({ query })}
        onSubmit={handleSearch} onPlace={chooseSearch} onHome={home} onBlindBox={blindBox}
        onRoutes={() => setModal('routes')} onAdd={() => openAdd()} onFootprint={() => setModal('footprint')}
        onTheme={theme => setPreference({ theme })} onCover={coverMode => setPreference({ coverMode })} />
      {storageError && <div className="storage-message section-row" role="alert">
        <span>{storageError}</span>
        {!picking && <button className="quiet-button" onClick={() => setModal('footprint')}>打开备份</button>}
      </div>}
      <main className="atlas-workspace">
        <ExploreSidebar {...placeActions} suspended={picking} filters={filters} places={visible} allPlaces={places}
          selected={selected} hovered={listHover || pinHover} mapHover={pinHover} linked={linked} mobileOpen={mobileList}
          onMobileClose={() => setMobileList(false)} onFilter={adjustFilters} onProvince={focusProvince} onHover={setListHover}
          onOpen={place => openPlace(place, true)} onClear={home} />
        <div ref={mapStage} className="map-stage">
          <ChinaAtlasMap ref={map} allPlaces={places} visiblePlaces={visible} selectedProvince={filters.province}
            selectedPlace={detail ?? placeIndex.get(locatedId)} season={filters.season} seasonMode={seasonMode}
            progress={progress} hovered={listHover}
            route={displayedRoute} previewName={preview?.title ?? ''} onClearPreview={() => setPreview(undefined)}
            directPins={Boolean(filters.query.trim()) && visible.length > 0 && visible.length <= 24}
            tripIds={tripIds} onTrip={toggleTrip}
            linked={linked} onLink={value => {
              setLinked(value)
              if (!value) adjustFilters({ bounds: undefined })
            }} onBounds={onBounds} onProvince={province => focusProvince(province.name)} onReset={() => focusProvince('')}
            onHover={setPinHover} onPlace={place => openPlace(place)}
            picking={picking} onCancelPick={() => setPicking(false)} onPick={pick => {
              setPicked(pick)
              setPicking(false)
            }} />
          {!picking && <button className="quiet-button mobile-explore" aria-expanded={mobileList} onClick={() => {
            setMobileList(!mobileList)
            if (!mobileList) { setDetailStack([]); setTripOpen(false) }
          }}><PanelsTopLeft size={17} />探索列表</button>}
          {!picking && comparePlaces.length > 0 && <aside className="compare-tray" aria-label="已选对比地点">
            <Columns3 size={16} aria-hidden="true" />
            <span className="compare-tray-names" title={comparePlaces.map(place => place.name).join('、')}>
              {comparePlaces.map(place => place.name).join('、')}
            </span>
            <strong>{comparePlaces.length}/3</strong>
            <button type="button" className="quiet-button" onClick={() => setModal('compare')}>开始对比</button>
            <button type="button" className="quiet-button" onClick={() => setCompareIds([])}>清空</button>
          </aside>}
          <TripDock ref={dock} trip={activeTrip} trips={progress.savedTrips} places={placeIndex} open={tripOpen} hidden={picking}
            onToggle={open => {
              if (open) setPreview(undefined)
              setTripOpen(open)
            }} onUpdate={editTrip} onSelect={id => {
              update(current => ({ ...current, activeTripId: id }))
              setPreview(undefined)
            }}
            onCreate={() => insertTrip(newTrip())} onDelete={deleteTrip} onRoutes={() => setModal('routes')}
            onPlace={place => openPlace(place, true)} onNotify={notify} />
          {!picking && detail && <PlaceDetailDrawer {...placeActions} key={detail.id} place={detail} places={places}
            canBack={detailStack.length > 1} onBack={() => setDetailStack(current => current.slice(0, -1))}
            onClose={() => setDetailStack([])} onOpen={place => openPlace(place, false, true)}
            onLocate={place => {
              map.current?.flyTo(place.coords)
              setLocatedId(place.id)
              setDetailStack([])
            }}
            onEdit={() => openAdd(progress.customPlaces.find(item => item.id === detail.id))}
            onDelete={() => deletePlace(detail)}
            onImage={setImage} onNote={(id, note) => update(current => ({ ...current, notesById: { ...current.notesById, [id]: note } }))} />}
          {toast && <BlindBoxToast {...toast} onClose={() => setToast(undefined)} />}
          <AppUpdater />
        </div>
      </main>
      {modal === 'routes' && <CuratedRoutesModal places={placeIndex} coverMode={progress.coverMode} onClose={() => setModal(undefined)}
        onPreview={route => {
          setModal(undefined)
          setFilters(emptyFilters)
          setDetailStack([])
          setPreview(route)
          map.current?.fitPlaces(routeStops(route).map(({ place }) => place), tripOpen ? bottomInset() : 0)
        }} onImport={route => {
          insertTrip(cloneRoute(route))
          setModal(undefined)
          setTripOpen(true)
          setDetailStack([])
          notify('已导入「' + route.title + '」')
        }} />}
      {modal === 'add' && <AddPlaceModal key={editing?.id ?? 'new-place'} province={filters.province} places={places}
        editing={editing} existingImage={editing && progress.customImagesById[editing.id]} picking={picking} picked={picked}
        onPick={() => { setMobileList(false); setPicking(true) }}
        onSave={savePlace} onClose={() => setModal(undefined)} />}
      {modal === 'compare' && comparePlaces.length > 0 && <CompareModal places={comparePlaces} allPlaces={places}
        progress={progress} seasonMode={seasonMode} tripIds={tripIds} onClose={() => setModal(undefined)} onOpen={place => {
          setModal(undefined)
          openPlace(place, true)
        }} onTrip={toggleTrip} onRemove={place => {
          toggleCompare(place)
          if (comparePlaces.length === 1) setModal(undefined)
        }} />}
      {modal === 'footprint' && <FootprintModal progress={progress} places={places} recovery={recovery} onRestore={(source, mode) => {
        const stats = restore(source, mode)
        if (mode === 'replace') setCompareIds([])
        home()
        return stats
      }} onProvince={province => {
        setModal(undefined)
        focusProvince(province.name)
      }} onClose={() => setModal(undefined)} />}
    </div>
    <PrintableTrip trip={activeTrip} places={placeIndex} />
  </>
}

