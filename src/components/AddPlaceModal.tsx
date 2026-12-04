import { useEffect, useState } from 'react'
import { Camera, MapPin, Plus } from 'lucide-react'
import { provinces } from '../data'
import { validCoords } from '../store/useAtlasStore'
import type { Coordinates, CustomPlaceRecord, IllustrationKind, Place, PlaceType } from '../types/atlas'
import { attractionArt, foodArt, provinceByName } from '../utils/filter'
import { compressImage } from '../utils/image'
import { AtlasDialog } from './AtlasDialog'
import { ArtworkCover } from './ArtworkCover'

export type MapPick = { coords: Coordinates; province: string }

interface Props {
  province: string
  places: Place[]
  editing?: CustomPlaceRecord
  existingImage?: string
  picking: boolean
  picked?: MapPick
  onPick(): void
  onSave(place: CustomPlaceRecord, image: string): void
  onClose(): void
}

export function AddPlaceModal(props: Props) {
  const { editing, picked } = props
  const initialProvince = provinceByName.get(editing?.province ?? props.province) ?? provinces[0]
  const [type, setType] = useState<PlaceType>(editing?.type ?? 'attraction')
  const [province, setProvince] = useState(initialProvince.name)
  const [city, setCity] = useState(editing?.city ?? '')
  const [longitude, setLongitude] = useState(String((editing?.coords ?? initialProvince.coords)[0]))
  const [latitude, setLatitude] = useState(String((editing?.coords ?? initialProvince.coords)[1]))
  const [image, setImage] = useState(props.existingImage ?? '')
  const [illustrationKind, setIllustrationKind] = useState<IllustrationKind>(editing?.illustrationKind ?? 'city')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const cities = new Map(props.places.filter(place => place.province === province).map(place => [place.city, place.coords]))
  const food = type === 'food'
  useEffect(() => {
    if (!picked) return
    setProvince(picked.province)
    setLongitude(picked.coords[0].toFixed(3))
    setLatitude(picked.coords[1].toFixed(3))
  }, [picked])

  function changeType(next: PlaceType) {
    if (next === type) return
    setType(next)
    setIllustrationKind(next === 'food' ? 'meal' : 'city')
  }

  return <AtlasDialog title={editing ? '编辑我的宝藏' : '收录我的宝藏'} className="add-dialog" suspended={props.picking} onClose={props.onClose}>
    <form className="add-form" onSubmit={event => {
      event.preventDefault()
      const input = new FormData(event.currentTarget)
      const text = (key: string) => String(input.get(key) ?? '').trim()
      const lines = (key: string) => text(key).split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      const coords: CustomPlaceRecord['coords'] = [Number(longitude), Number(latitude)]
      const price = Number(text('price'))
      if (!text('name') || !city.trim() || !text('category') || !validCoords(coords) ||
        !Number.isFinite(price) || price < 0 || price > 100_000) {
        setError('请检查名称、城市、分类、价格与经纬度。')
        return
      }
      if (lines('tips').length > 100 || lines('warnings').length > 100) {
        setError('动线和避坑提醒最多各填 100 条。')
        return
      }
      props.onSave({
        id: editing?.id ?? 'custom-' + crypto.randomUUID(), type, name: text('name'), province, city: city.trim(), coords,
        category: text('category'), price, illustrationKind,
        summary: text('summary'), practicalTips: lines('tips'), avoidPitfalls: lines('warnings'),
      }, image)
    }}>
      <div className="layer-tabs">
        <button type="button" aria-pressed={!food} onClick={() => changeType('attraction')}>景点</button>
        <button type="button" aria-pressed={food} onClick={() => changeType('food')}>美食</button>
      </div>
      <div className="form-grid">
        <label className="span-two">名称<input name="name" defaultValue={editing?.name} maxLength={120} required
          placeholder={food ? '例如 城南糯米糍' : '例如 松林观景台'} /></label>
        <label>省份<select aria-label="省份" value={province} onChange={event => {
          const next = provinceByName.get(event.target.value)!
          setProvince(next.name)
          setCity('')
          setLongitude(String(next.coords[0]))
          setLatitude(String(next.coords[1]))
        }}>{provinces.map(item => <option key={item.adcode}>{item.name}</option>)}</select></label>
        <label>城市<input name="city" value={city} maxLength={120} required onChange={event => setCity(event.target.value)} list="custom-cities" />
          <datalist id="custom-cities">{[...cities.keys()].map(name => <option key={name} value={name} />)}</datalist>
        </label>
        <label>经度<input type="number" min={73} max={136} step="any" required value={longitude} onChange={event => setLongitude(event.target.value)} /></label>
        <label>纬度<input type="number" min={3} max={54} step="any" required value={latitude} onChange={event => setLatitude(event.target.value)} /></label>
        <div className="span-two"><button className="quiet-button" type="button" onClick={props.onPick}>
          <MapPin size={16} />在地图上点选
        </button></div>
        <label className="span-two"><span className="inline-label"><MapPin size={14} />复用同省城市点位</span>
          <select aria-label="复用城市坐标" value="" onChange={event => {
            const name = event.target.value
            const coords = cities.get(name)
            if (!coords) return
            setCity(name)
            setLongitude(String(coords[0]))
            setLatitude(String(coords[1]))
          }}><option value="">选择一座城市</option>{[...cities.keys()].map(name => <option key={name}>{name}</option>)}</select></label>
        <label>分类<input name="category" defaultValue={editing?.category} required maxLength={60}
          placeholder={food ? '例如 糕点' : '例如 自然风景'} /></label>
        <label>{food ? '人均价格（元）' : '参考门票（元）'}<input type="number" min={0} max={100000} step=".01" name="price" defaultValue={editing?.price ?? 0} required /></label>
        <label className="span-two">简介<textarea name="summary" defaultValue={editing?.summary} rows={2} maxLength={2000} /></label>
        <label>{food ? '点单贴士' : '游玩动线'}<textarea name="tips" defaultValue={editing?.practicalTips.join('\n')} rows={3} maxLength={1000} placeholder="每条写一行" /></label>
        <label>避坑提醒<textarea name="warnings" defaultValue={editing?.avoidPitfalls.join('\n')} rows={3} maxLength={1000} placeholder="每条写一行" /></label>
      </div>
      <fieldset className="art-picker"><legend>风物插画</legend>
        {Object.entries(food ? foodArt : attractionArt).map(([kind, label]) => <button className="art-choice"
          key={kind} type="button" aria-label={label} aria-pressed={illustrationKind === kind}
          onClick={() => setIllustrationKind(kind as IllustrationKind)}>
          <ArtworkCover id={'art-' + kind} name={label} illustrationKind={kind as IllustrationKind} mode="illustration" />
          <span>{label}</span>
        </button>)}
      </fieldset>
      <label className="file-label">
        {image && <img src={image} alt="待收录照片" />}
        <Camera size={17} /> {loading ? '正在压缩图片' : image ? '替换实拍图' : '上传实拍图（可选）'}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" aria-label="上传宝藏照片"
          disabled={loading} onChange={async event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            setLoading(true)
            setError('')
            try { setImage(await compressImage(file)) }
            catch { setError('无法读取这张图片，请选择 30 MB 以内的图片。') }
            finally { setLoading(false) }
          }} />
      </label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="quiet-button" onClick={props.onClose}>取消</button>
        <button type="submit" className="primary-button" disabled={loading}><Plus size={17} />保存宝藏</button></div>
    </form>
  </AtlasDialog>
}

