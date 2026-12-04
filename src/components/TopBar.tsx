import { useEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Compass, MapPinned, Palette, Plus, Route, Search, Shuffle, X } from 'lucide-react'
import { themeList } from '../config/themes'
import type { AtlasProgress, Place, ThemeId } from '../types/atlas'

const hot = ['川西', '免费', '早茶', '火锅', '雪山', '古镇', '海岛', '夜宵']

interface Props {
  searchRef: Ref<HTMLInputElement>
  suspended?: boolean
  progress: AtlasProgress
  counts: { sights: number; foods: number }
  query: string
  suggestions: Place[]
  routes: number
  onQuery(query: string): void
  onSubmit(query: string): void
  onPlace(place: Place): void
  onHome(): void
  onBlindBox(): void
  onRoutes(): void
  onAdd(): void
  onFootprint(): void
  onTheme(theme: ThemeId): void
  onCover(mode: AtlasProgress['coverMode']): void
}

export function TopBar(props: Props) {
  const [searchOpen, setSearchOpen] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  const search = useRef<HTMLFormElement>(null)
  const skin = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!search.current?.contains(event.target as Node)) setSearchOpen(false)
      if (!skin.current?.contains(event.target as Node)) setThemeOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  return <header className="topbar" inert={props.suspended}>
    <div className="brand-group">
      <button className="brand" type="button" aria-label="山河寻味 · 返回全国" onClick={props.onHome}>
        <span className="brand-mark"><Compass size={20} strokeWidth={1.6} /></span><span>山河寻味</span>
      </button>
      <span className="catalog-count">34 省 · {props.counts.sights} 景 · {props.counts.foods} 味</span>
    </div>
    <form className="atlas-search" ref={search} role="search" onSubmit={event => {
      event.preventDefault()
      setSearchOpen(false)
      props.onSubmit(props.query)
    }} onKeyDown={event => {
      if (event.key === 'Escape' && searchOpen) {
        event.preventDefault()
        setSearchOpen(false)
      }
    }}>
      <Search size={17} aria-hidden="true" />
      <input ref={props.searchRef} aria-label="搜索地点或风味" aria-keyshortcuts="/" type="search" placeholder="搜目的地、风味或街区" autoComplete="off"
        value={props.query} onFocus={() => setSearchOpen(true)} onChange={event => {
          setSearchOpen(true)
          props.onQuery(event.target.value)
        }} />
      {props.query && <button type="button" className="input-clear icon-button" aria-label="清空搜索"
        onClick={() => props.onQuery('')}><X size={15} /></button>}
      {searchOpen && <div className="search-popover">
        <strong>热门探索</strong>
        <div className="chips">{hot.map(word => <button type="button" className="chip" key={word} onClick={() => {
          props.onQuery(word)
          props.onSubmit(word)
          setSearchOpen(false)
        }}>{word}</button>)}</div>
        {props.query && props.suggestions.length > 0 && <ul aria-label="搜索建议">
          {props.suggestions.map(place => <li key={place.id}><button type="button" onClick={() => {
            setSearchOpen(false)
            props.onPlace(place)
          }}><span>{place.name}</span><small>{place.city} · {place.type === 'food' ? '美食' : '景点'}</small></button></li>)}
        </ul>}
      </div>}
    </form>
    <nav className="top-actions" aria-label="地图功能">
      <button type="button" className="quiet-button" onClick={props.onBlindBox}><Shuffle size={15} />盲盒飞跃</button>
      <button type="button" className="quiet-button" onClick={props.onRoutes}><Route size={16} />精选路线<span className="action-count">{props.routes}</span></button>
      <button type="button" className="primary-button" onClick={props.onAdd}><Plus size={16} /><span>收录宝藏</span></button>
      <div className="theme-anchor" ref={skin} onKeyDown={event => {
        if (event.key === 'Escape' && themeOpen) { event.preventDefault(); setThemeOpen(false) }
      }}>
        <button type="button" className="icon-button skin-trigger" aria-label="切换主题与封面" aria-expanded={themeOpen}
          onClick={() => setThemeOpen(!themeOpen)}><Palette size={18} /></button>
        {themeOpen && <div className="theme-popover">
          <strong>地图风格</strong>
          {themeList.map(theme => <button key={theme.id} type="button" className="theme-option"
            aria-pressed={props.progress.theme === theme.id} onClick={() => props.onTheme(theme.id)}>
            <span className="theme-swatch" data-theme={theme.id} /><span>{theme.name}<small>{theme.description}</small></span>
          </button>)}
          <div className="segmented" aria-label="封面样式">
            <button type="button" aria-pressed={props.progress.coverMode === 'photo'} onClick={() => props.onCover('photo')}>实景图</button>
            <button type="button" aria-pressed={props.progress.coverMode === 'illustration'} onClick={() => props.onCover('illustration')}>插画</button>
          </div>
        </div>}
      </div>
      <button type="button" className="icon-button" title="我的足迹与备份" aria-label="我的足迹与备份"
        onClick={props.onFootprint}><MapPinned size={19} /></button>
    </nav>
  </header>
}

