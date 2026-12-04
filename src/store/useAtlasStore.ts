import { useEffect, useState } from 'react'
import { defaultTheme, themeList } from '../config/themes'
import type { AtlasProgress, CustomPlaceInput, CustomPlaceRecord, SavedTrip, TripStop } from '../types/atlas'
import { defaultPlaces, provinceByName } from '../utils/filter'
import { newTrip } from '../utils/trip'

export const storageKey = 'shanhe-atlas-progress'
const builtinIds = new Set(defaultPlaces.map(place => place.id))
const arts = new Set(['snow', 'lake', 'town', 'heritage', 'island', 'canyon', 'grassland', 'city',
  'hotpot', 'noodles', 'dim-sum', 'grill', 'snack', 'seafood', 'meal', 'dessert'])
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const isString = (value: unknown, max = 10_000): value is string => typeof value === 'string' && value.length <= max
const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,100}$/i.test(value) && !Object.hasOwn(Object.prototype, value)
const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const isDay = (value: unknown): value is number => isNumber(value, 1, 99) && Number.isInteger(value)
const isImage = (value: unknown): value is string =>
  isString(value, 1_500_000) && /^data:image\/(?:jpeg|png|webp|avif|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)

export const validCoords = (coords: unknown) =>
  Array.isArray(coords) && coords.length === 2 && isNumber(coords[0], 73, 136) && isNumber(coords[1], 3, 54)

export function defaultProgress(): AtlasProgress {
  const trip = newTrip('我的逛吃计划', 'my-trip')
  return {
    version: 2, theme: defaultTheme, coverMode: 'photo', visitedAttractionIds: [], tastedFoodIds: [],
    favoriteAttractionIds: [], favoriteFoodIds: [], notesById: {}, customImagesById: {},
    customPlaces: [], savedTrips: [trip], activeTripId: trip.id,
  }
}

function invalid(message: string): never {
  throw new Error('备份格式无效，' + message)
}

function readMap(value: unknown, valid: (item: unknown) => item is string) {
  if (!isObject(value) || !Object.entries(value).every(([key, entry]) => isId(key) && valid(entry))) {
    return invalid('请检查笔记或图片字段。')
  }
  return value as Record<string, string>
}

function readPlace(value: unknown, legacy = false): CustomPlaceRecord {
  if (!isObject(value) || !isId(value.id) || builtinIds.has(value.id) ||
    !isString(value.name, 120) || !value.name.trim() || !isString(value.city, 120) || !value.city.trim() ||
    !isString(value.province) || !provinceByName.has(value.province) || !validCoords(value.coords) ||
    !isString(value.summary, 2000) || (value.type !== 'attraction' && value.type !== 'food') ||
    !isString(value.illustrationKind) || !arts.has(value.illustrationKind) ||
    (value.imageUrl !== undefined && !isImage(value.imageUrl))) return invalid('有一条自定义宝藏的资料无效。')
  const input = value as unknown as CustomPlaceInput & { id: string }
  const category = value.category ?? (legacy ? '个人收录' : undefined)
  const price = value.price ?? (legacy ? 0 : undefined)
  const practicalTips = value.practicalTips ?? (legacy ? [] : undefined)
  const avoidPitfalls = value.avoidPitfalls ?? (legacy ? [] : undefined)
  const validTips = (items: unknown): items is string[] =>
    Array.isArray(items) && items.length <= 100 && items.every(item => isString(item, 1000))
  if (!isString(category, 60) || !category.trim() || !isNumber(price, 0, 100_000) ||
    !validTips(practicalTips) || !validTips(avoidPitfalls)) return invalid('请检查自定义宝藏的分类、价格或攻略。')
  const { id, name, type, province, city, coords, summary, illustrationKind, imageUrl } = input
  return { id, name, type, province, city, coords, summary, illustrationKind, imageUrl, category, price, practicalTips, avoidPitfalls }
}

function readTrip(value: unknown): SavedTrip {
  if (!isObject(value) || !isId(value.id) || !isString(value.name, 120) || !value.name.trim() ||
    !isDay(value.days) || !Array.isArray(value.stops) || value.stops.length > 1000 ||
    !isString(value.createdAt) || !isString(value.updatedAt) ||
    (value.startDate !== undefined && !isString(value.startDate, 30))) return invalid('有一份行程的资料无效。')
  const { id, name, days, createdAt, updatedAt, startDate } = value
  const stops: TripStop[] = value.stops.map(stop => {
    if (!isObject(stop) || !isId(stop.id) || !isId(stop.placeId) || !isDay(stop.day) || stop.day > days ||
      !isString(stop.note) || !['attraction', 'food', 'custom'].includes(stop.type as string) ||
      (stop.scheduledTime !== undefined && !isString(stop.scheduledTime, 30))) return invalid('有一个行程站点无效。')
    const { id, placeId, day, note, type, scheduledTime } = stop as unknown as TripStop
    return { id, placeId, day, note, type, scheduledTime }
  })
  if (new Set(stops.map(stop => stop.id)).size !== stops.length) return invalid('有重复的行程站点编号。')
  if (value.customPlaces !== undefined && !Array.isArray(value.customPlaces)) return invalid('请检查行程中的个人宝藏。')
  return {
    id, name, days, createdAt, updatedAt, startDate, stops,
    customPlaces: (value.customPlaces ?? []).map(place => readPlace(place, true)),
  }
}

export function parseBackup(source: string): AtlasProgress {
  if (source.length > 20_000_000) return invalid('文件大于 20 MB。')
  let value: unknown
  try { value = JSON.parse(source) } catch { return invalid('文件需要是有效的 JSON。') }
  if (!isObject(value) || ![undefined, 1, 2].includes(value.version as number | undefined)) {
    return invalid('版本不受支持。')
  }
  const base = defaultProgress()
  const legacy = value.version !== 2
  if (!themeList.some(theme => theme.id === value.theme) || (value.coverMode !== 'photo' && value.coverMode !== 'illustration') ||
    !Array.isArray(value.savedTrips) || value.savedTrips.length > 500 ||
    (!Array.isArray(value.customPlaces) && !(legacy && value.customPlaces === undefined))) {
    return invalid('缺少主题、封面或行程字段。')
  }
  const ids = (key: keyof AtlasProgress) => {
    const list = value[key]
    if (!Array.isArray(list) || !list.every(isId)) return invalid('请检查打卡和心愿单。')
    return [...new Set(list)]
  }
  const savedTrips = value.savedTrips.map(readTrip)
  if (new Set(savedTrips.map(trip => trip.id)).size !== savedTrips.length) return invalid('有重复的行程编号。')
  const customPlaces = new Map<string, CustomPlaceRecord>()
  for (const raw of (value.customPlaces ?? []) as unknown[]) {
    const place = readPlace(raw, legacy)
    if (customPlaces.has(place.id)) return invalid('有重复的个人宝藏编号。')
    customPlaces.set(place.id, place)
  }
  for (const trip of savedTrips) {
    for (const raw of trip.customPlaces) if (!customPlaces.has(raw.id)) customPlaces.set(raw.id, readPlace(raw, true))
    for (const stop of trip.stops) {
      const custom = customPlaces.get(stop.placeId)
      if (custom) stop.type = custom.type
      else if (!builtinIds.has(stop.placeId)) return invalid('行程引用了备份中不存在的宝藏。')
    }
    trip.customPlaces = []
  }
  const trips = savedTrips.length ? savedTrips : base.savedTrips
  if ((!legacy || value.activeTripId !== undefined) && !trips.some(trip => trip.id === value.activeTripId)) {
    return invalid('当前行程编号无法匹配。')
  }
  const notesById = readMap(legacy ? value.notesById ?? {} : value.notesById, isString)
  const customImagesById = readMap(legacy ? value.customImagesById ?? {} : value.customImagesById, isImage)
  for (const place of customPlaces.values()) {
    if (place.imageUrl && !customImagesById[place.id]) customImagesById[place.id] = place.imageUrl
    delete place.imageUrl
  }
  return {
    ...base, theme: value.theme as AtlasProgress['theme'], coverMode: value.coverMode,
    visitedAttractionIds: ids('visitedAttractionIds'), tastedFoodIds: ids('tastedFoodIds'),
    favoriteAttractionIds: ids('favoriteAttractionIds'), favoriteFoodIds: ids('favoriteFoodIds'),
    notesById, customImagesById, customPlaces: [...customPlaces.values()],
    savedTrips: trips, activeTripId: (value.activeTripId as string | undefined) ?? trips[0].id,
  }
}

export const exportBackup = (progress: AtlasProgress) => JSON.stringify(progress, null, 2)

function loadProgress() {
  try {
    const saved = localStorage.getItem(storageKey)
    return { progress: saved ? parseBackup(saved) : defaultProgress(), error: '' }
  } catch {
    return { progress: defaultProgress(), error: '无法读取本机记录。可在足迹面板恢复 JSON 备份。' }
  }
}

export function useAtlasStore() {
  const [initial] = useState(loadProgress)
  const [progress, update] = useState(initial.progress)
  const [storageError, setStorageError] = useState(initial.error)

  useEffect(() => {
    document.documentElement.dataset.theme = progress.theme
  }, [progress.theme])

  useEffect(() => {
    if (progress === initial.progress) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress))
      setStorageError('')
    } catch {
      setStorageError('本机存储空间不足或不可用。当前更改可通过 JSON 备份保存。')
    }
  }, [initial, progress])

  function restore(source: string) {
    const restored = parseBackup(source)
    localStorage.setItem(storageKey, JSON.stringify(restored))
    update(restored)
  }

  return { progress, update, storageError, restore }
}

