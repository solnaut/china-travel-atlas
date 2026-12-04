export type ThemeId = 'magazine' | 'nightmap' | 'song' | 'film'
export type Region = '华东' | '华南' | '西南' | '西北' | '华北' | '东北' | '华中' | '港澳台'
export type Season = '春' | '夏' | '秋' | '冬'
export type SeasonMode = 'peak' | 'offPeak'
export type Coordinates = [lng: number, lat: number]
export type AttractionArt = 'snow' | 'lake' | 'town' | 'heritage' | 'island' | 'canyon' | 'grassland' | 'city'
export type FoodArt = 'hotpot' | 'noodles' | 'dim-sum' | 'grill' | 'snack' | 'seafood' | 'meal' | 'dessert'
export type IllustrationKind = AttractionArt | FoodArt
export type PlaceType = 'attraction' | 'food'
export type Difficulty = '低' | '中' | '高'

export interface ProvinceMeta {
  name: string
  shortName: string
  abbreviation: string
  adcode: number
  region: Region
  coords: Coordinates
  summary: string
  bestSeasons: Season[]
}

export interface ThemeConfig {
  id: ThemeId
  name: string
  description: string
  colorScheme: 'light' | 'dark'
}

interface AtlasPlace {
  id: string
  name: string
  province: ProvinceMeta['name']
  city: string
  region: Region
  coords: Coordinates
  category: string
  tags: string[]
  wikiTitle: string
  wikiTitleEn?: string
  summary: string
}

export interface Attraction extends AtlasPlace {
  bestSeasons: Season[]
  illustrationKind: AttractionArt
  rating: number
  popularity: number
  pricing: {
    ticketPeak: number
    ticketOffPeak: number
    freePolicy: string
    extraCosts: { name: string; price: number; required: boolean }[]
    estimatedTotal: number
    bookingDifficulty: Difficulty
    bookingTip: string
  }
  guide: {
    duration: string
    durationHours: number
    physicalLevel: Difficulty
    suitableFor: string[]
    routeSteps: string[]
    tips: string[]
    avoidPitfalls: string[]
  }
  nearbyFoodIds: string[]
  nearbyAttractionIds: string[]
}

export interface FoodItem extends AtlasPlace {
  flavors: string[]
  spicyLevel: 0 | 1 | 2 | 3
  pricePerPerson: [min: number, max: number]
  avgPrice: number
  bestTimes: string[]
  illustrationKind: FoodArt
  recommendedAreas: string[]
  howToOrder: string[]
  avoidPitfalls: string[]
  relatedAttractionIds: string[]
}

export interface RouteStop {
  type: PlaceType
  id: string
  day: number
  note: string
}

export interface CuratedRoute {
  id: string
  title: string
  subtitle: string
  region: Region
  days: number
  bestSeasons: Season[]
  styleTags: string[]
  estimatedBudget: [min: number, max: number]
  stops: RouteStop[]
}

export interface TripStop {
  id: string
  type: PlaceType | 'custom'
  placeId: string
  day: number
  note: string
  scheduledTime?: string
}

export interface CustomPlaceInput {
  name: string
  type: PlaceType
  province: ProvinceMeta['name']
  city: string
  coords: Coordinates
  summary: string
  illustrationKind: IllustrationKind
  imageUrl?: string
}

export interface SavedTrip {
  id: string
  name: string
  startDate?: string
  days: number
  seasonMode?: SeasonMode
  travelers?: number
  stops: TripStop[]
  customPlaces: (CustomPlaceInput & { id: string })[]
  createdAt: string
  updatedAt: string
}

export interface UserProgress {
  theme: ThemeId
  coverMode: 'photo' | 'illustration'
  visitedAttractionIds: string[]
  tastedFoodIds: string[]
  favoriteAttractionIds: string[]
  favoriteFoodIds: string[]
  savedTrips: SavedTrip[]
}

export interface CustomPlaceRecord extends CustomPlaceInput {
  id: string
  category: string
  price: number
  practicalTips: string[]
  avoidPitfalls: string[]
}

export interface AtlasProgress extends UserProgress {
  version: 2
  notesById: Record<string, string>
  customImagesById: Record<string, string>
  customPlaces: CustomPlaceRecord[]
  activeTripId: string
}

export type Place = (Attraction & { type: 'attraction' }) | (FoodItem & { type: 'food' })

