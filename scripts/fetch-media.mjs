import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { cleanImage, imageExtension } from './image-bytes.mjs'
import { encodeWebp } from './lib/encode-webp.mjs'

const root = new URL('../', import.meta.url)
const regionDir = new URL('src/data/regions/', root)
const srcRoot = new URL('src/', root)
const manifestFile = new URL('src/data/media-manifest.json', root)
const creditsFile = new URL('public/media/credits.json', root)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(srcRoot.href) && specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) {
      return nextResolve(specifier + '.ts', context)
    }
    return nextResolve(specifier, context)
  },
})

async function readJson(url, fallback) {
  try {
    return JSON.parse(await readFile(url, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return fallback
  }
}

const regions = ['east', 'south', 'southwest', 'northwest', 'north', 'northeast', 'central', 'hmt']
const selected = process.argv.slice(2)
if (selected.some(region => !regions.includes(region))) throw new Error('Pass region module names, or omit them to fetch all')
const items = []
for (const region of selected.length ? selected : regions) {
  const record = await import(new URL(region + '.ts', regionDir))
  for (const { attractions, foods } of record[region]) {
    items.push(...attractions.map(item => ({ ...item, group: 'attractions' })))
    items.push(...foods.map(item => ({ ...item, group: 'foods' })))
  }
}

const imageLimit = 2_000_000
const headers = { 'User-Agent': process.env.ATLAS_MEDIA_USER_AGENT ||
  'ChinaTravelAtlas/0.1 (offline media preparation; https://github.com/solnaut/china-travel-atlas)' }
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
const blockedHosts = new Map()
const requestsInFlight = new Map()
const requestsQueued = new Map()
let requestNumber = 0
async function request(address, read) {
  const url = new URL(address)
  if ((blockedHosts.get(url.hostname) ?? 0) > Date.now()) return undefined
  const interval = 320
  const now = Date.now()
  const scheduled = Math.max(now, requestsQueued.get(url.hostname) ?? now)
  requestsQueued.set(url.hostname, scheduled + interval)
  await pause(scheduled - now)
  if ((blockedHosts.get(url.hostname) ?? 0) > Date.now()) return undefined
  while ((requestsInFlight.get(url.hostname) ?? 0) >= 2) await pause(150)
  if ((blockedHosts.get(url.hostname) ?? 0) > Date.now()) return undefined
  requestsInFlight.set(url.hostname, (requestsInFlight.get(url.hostname) ?? 0) + 1)
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(8_000) })
    if (response.status === 429 || response.status === 503) {
      const header = response.headers.get('retry-after')
      const retry = Number(header) || Math.max(0, Math.ceil((Date.parse(header) - Date.now()) / 1000)) || 20
      blockedHosts.set(url.hostname, Date.now() + retry * 1000)
      console.warn(`${url.hostname} returned ${response.status}; pausing requests to that host for ${retry}s`)
    }
    if (!response.ok) {
      await response.body?.cancel()
      return undefined
    }
    return await read(response)
  } catch (error) {
    if (requestNumber++ < 8) console.warn(`${url.hostname}: ${error.cause?.code ?? error.message}`)
    return undefined
  } finally {
    requestsInFlight.set(url.hostname, requestsInFlight.get(url.hostname) - 1)
  }
}

const manifest = await readJson(manifestFile, {})
const credits = await readJson(creditsFile, {})
const rejected = await readJson(new URL('./media-review.json', import.meta.url), {})
const preferred = await readJson(new URL('./media-picks.json', import.meta.url), {})
const commons = 'commons.wikimedia.org'
const fileTitle = file => 'File:' + file.replaceAll('_', ' ')
const isRejected = (id, file) => Boolean(file && rejected[id]?.some(rejectedFile => fileTitle(rejectedFile) === fileTitle(file)))
const filePage = file => new URL('wiki/File:' + encodeURIComponent(file.replaceAll(' ', '_')), 'https://commons.wikimedia.org/').href
const imageInfo = {
  action: 'query', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '760',
  iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl', format: 'json', formatversion: '2',
}
const plainText = metadata => typeof metadata?.value === 'string'
  ? metadata.value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
  : undefined
const obsoleteFiles = new Set()

async function saveImage(local, bytes) {
  const temporary = new URL(local.href + '.tmp')
  await writeFile(temporary, bytes)
  await rename(temporary, local)
}

const cached = async item => {
  const local = manifest[item.id]
  if (!local || !new RegExp(`^/media/${item.group}/${item.id}\\.(jpg|png|webp)$`).test(local)) return false
  const url = new URL('public' + local, root)
  const original = await readFile(url).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!original || isRejected(item.id, credits[item.id]?.file)) {
    if (original) obsoleteFiles.add(url.href)
    delete manifest[item.id]
    delete credits[item.id]
    return false
  }
  const cleaned = cleanImage(original)
  if (!cleaned || !imageExtension(cleaned)) {
    obsoleteFiles.add(url.href)
    delete manifest[item.id]
    delete credits[item.id]
    return false
  }
  return true
}
const queue = []
for (const item of items) if (!(await cached(item))) queue.push(item)

function imageLabels(page, language) {
  const file = page?.pageimage
  if (!file || !page.thumbnail?.source) return null
  if (!/\.(jpe?g|png|webp)$/i.test(file)) return null
  return {
    source: page.thumbnail.source,
    fileUrl: filePage(file),
    article: new URL('wiki/' + encodeURIComponent(page.title.replaceAll(' ', '_')), `https://${language}.wikipedia.org/`).href,
    file,
  }
}

const rasterFile = /\.(?:jpe?g|png|webp)$/i
const unrelatedFile = /\b(?:maps?|icons?|logos?|portraits?|screenshots?|diagrams?|flags?|emblems?|seals?|locator|coat of arms)\b|地图|地圖|分布图|图标|圖示|徽标|徽章|人像|肖像|截图|截圖/i
const titleText = value => value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, '')
const photoMatches = (file, item) => {
  const title = titleText(file)
  const distinctNames = [item.name]
  if (item.type === 'attraction') distinctNames.push(item.wikiTitle, item.wikiTitleEn)
  else if (/(?:店|工厂|工廠|集团|集團|菜单|菜單)\./.test(file)) return false
  return distinctNames.some(name => name && title.includes(titleText(name.replace(/\s*\([^)]*\)$/, ''))))
}

function licensedPhoto(page) {
  const entry = page?.imageinfo?.[0]
  const metadata = entry?.extmetadata
  const file = page?.title?.replace(/^File:/, '')
  const license = plainText(metadata?.LicenseShortName)
  const author = plainText(metadata?.Artist)
  const licenseUrl = plainText(metadata?.LicenseUrl)
  if (!file || !rasterFile.test(file) || unrelatedFile.test(file) ||
      !entry?.thumburl || !/^image\/(?:jpeg|png|webp)$/.test(entry.mime) ||
      Math.min(entry.width, entry.height) < 250 || Math.max(entry.width / entry.height, entry.height / entry.width) > 3.6 ||
      !license || !/^(?:CC BY(?:-SA)?\b|CC0\b|Public domain\b)/i.test(license) ||
      (/^CC BY/i.test(license) && (!author || !licenseUrl))) return null
  return { source: entry.thumburl, original: entry.size <= imageLimit ? entry.url : undefined,
    file, fileUrl: filePage(file), author, license, licenseUrl }
}

async function commonsImages(params) {
  const query = new URLSearchParams({ ...imageInfo, ...params })
  const result = await request(`https://${commons}/w/api.php?${query}`, response => response.json())
  return (result?.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map(licensedPhoto).filter(Boolean)
}

async function searchCommons(item) {
  const names = [...new Set([item.name, item.wikiTitle, item.wikiTitleEn?.replace(/\s*\([^)]*\)$/, '')].filter(Boolean))]
  for (const name of names) {
    const photos = await commonsImages({
      generator: 'search', gsrnamespace: '6', gsrlimit: '8', gsrsearch: '"' + name.replaceAll('"', '') + '"',
    })
    const matches = photos.filter(photo => !isRejected(item.id, photo.file) && photoMatches(photo.file, item))
    if (matches.length) return matches
  }
  return []
}

const candidates = new Map()
const preferredItems = queue.filter(item => preferred[item.id])
for (let start = 0; start < preferredItems.length; start += 12) {
  const batch = preferredItems.slice(start, start + 12)
  const photos = await commonsImages({ titles: batch.map(item => fileTitle(preferred[item.id])).join('|') })
  for (const { id } of batch) {
    const photo = photos.find(entry => fileTitle(entry.file) === fileTitle(preferred[id]))
    if (photo && !isRejected(id, photo.file)) candidates.set(id, [photo])
  }
}
const leads = new Map()
for (const [language, key] of [['zh', 'wikiTitle'], ['en', 'wikiTitleEn']]) {
  const byTitle = Map.groupBy(queue.filter(item => !candidates.has(item.id) && item[key]), item => item[key].replaceAll('_', ' '))
  const titles = [...byTitle.keys()]
  for (let start = 0; start < titles.length; start += 20) {
    const batch = titles.slice(start, start + 20)
    const query = new URLSearchParams({ action: 'query', prop: 'pageimages', piprop: 'thumbnail|name', pilicense: 'free',
      pithumbsize: '640', redirects: '1', converttitles: '1', format: 'json', formatversion: '2', titles: batch.join('|') })
    const data = await request(`https://${language}.wikipedia.org/w/api.php?${query}`, response => response.json())
    if (!data?.query) continue
    const mappings = new Map([...data.query.normalized ?? [], ...data.query.converted ?? [], ...data.query.redirects ?? []]
      .map(({ from, to }) => [from, to]))
    const pages = new Map(data.query.pages.map(page => [page.title, page]))
    for (const title of batch) {
      let resolved = title
      const seen = new Set()
      while (mappings.has(resolved) && !seen.has(resolved)) {
        seen.add(resolved)
        resolved = mappings.get(resolved)
      }
      const image = imageLabels(pages.get(resolved), language)
      if (!image) continue
      for (const item of byTitle.get(title)) {
        if (isRejected(item.id, image.file) || !photoMatches(image.file, item)) continue
        const previous = leads.get(item.id) ?? []
        if (!previous.some(entry => entry.file === image.file)) leads.set(item.id, [...previous, image])
      }
    }
  }
}

const leadFiles = [...new Set([...leads.values()].flat().map(lead => lead.file))]
for (let start = 0; start < leadFiles.length; start += 12) {
  const photos = await commonsImages({ titles: leadFiles.slice(start, start + 12).map(fileTitle).join('|') })
  for (const [id, images] of leads) {
    const licensed = images.flatMap(lead => {
      const photo = photos.find(entry => fileTitle(entry.file) === fileTitle(lead.file))
      return photo ? [{ ...photo, article: lead.article }] : []
    })
    if (licensed.length) candidates.set(id, [...candidates.get(id) ?? [], ...licensed])
  }
}

async function download(image) {
  const url = new URL(image.source)
  const valid = address => address.protocol === 'https:' && !address.username && !address.password &&
    ['thumb.wikimedia.org', 'upload.wikimedia.org'].includes(address.hostname)
  if (!valid(url)) return null
  // Use the same cached thumbnail without the analytics parameters.
  url.search = ''
  const alternatives = [url.href]
  if (url.hostname === 'thumb.wikimedia.org') {
    url.hostname = 'upload.wikimedia.org'
    alternatives.push(url.href)
  }
  if (image.original && valid(new URL(image.original))) alternatives.push(image.original)
  for (const address of alternatives) {
    const bytes = await request(address, async response => {
      if (Number(response.headers.get('content-length')) > imageLimit) {
        await response.body?.cancel()
        return undefined
      }
      const chunks = []
      let length = 0
      for await (const chunk of response.body) {
        length += chunk.byteLength
        if (length > imageLimit) return undefined
        chunks.push(chunk)
      }
      return Buffer.concat(chunks)
    })
    if (!bytes || !cleanImage(bytes)) continue
    try {
      return encodeWebp(bytes, { keepWebp: false })
    } catch (error) {
      console.warn(`${image.file}: ${error.message}`)
    }
  }
  return null
}

for (const group of ['attractions', 'foods']) await mkdir(new URL('public/media/' + group + '/', root), { recursive: true })
const newImages = new Map()
let cursor = 0
let count = 0
async function worker() {
  for (let item = queue[cursor++]; item; item = queue[cursor++]) {
    async function saveCandidate(photos) {
      for (const image of photos) {
        const bytes = await download(image)
        if (!bytes) continue
        const path = `/media/${item.group}/${item.id}.webp`
        const local = new URL('public' + path, root)
        newImages.set(local.href, bytes)
        obsoleteFiles.delete(local.href)
        manifest[item.id] = path
        credits[item.id] = {
          source: image.fileUrl, article: image.article, file: image.file, path,
          author: image.author, license: image.license, licenseUrl: image.licenseUrl, changes: 'Resized and converted to WebP',
        }
        count++
        console.log(`Saved ${item.id}: ${image.file} (${image.license})`)
        return true
      }
      return false
    }
    if (!(await saveCandidate(candidates.get(item.id) ?? []))) await saveCandidate(await searchCommons(item))
  }
}
console.log(`Requesting media for ${queue.length} entries, ${candidates.size} have preselected licensed photos`)
await Promise.all(Array.from({ length: 4 }, worker))

const missingCredits = Object.values(credits).filter(credit => !credit.license)
for (let start = 0; start < missingCredits.length; start += 12) {
  const batch = missingCredits.slice(start, start + 12)
  const query = new URLSearchParams({
    action: 'query', prop: 'imageinfo', iiprop: 'extmetadata',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl', format: 'json', formatversion: '2',
    titles: [...new Set(batch.map(credit => fileTitle(credit.file)))].join('|'),
  })
  const url = `https://${commons}/w/api.php?${query}`
  let result = await request(url, response => response.json())
  if (!result) {
    const backoff = (blockedHosts.get(commons) ?? 0) - Date.now()
    if (backoff > 0 && backoff <= 12_000) {
      await pause(backoff + 100)
      result = await request(url, response => response.json())
    }
  }
  const pages = new Map(result?.query?.pages?.map(page => [page.title, page]) ?? [])
  for (const credit of batch) {
    const metadata = pages.get(fileTitle(credit.file))?.imageinfo?.[0]?.extmetadata
    if (!metadata) continue
    credit.author = plainText(metadata.Artist)
    credit.license = plainText(metadata.LicenseShortName)
    credit.licenseUrl = plainText(metadata.LicenseUrl)
  }
  await pause(350)
}

for (const [file, bytes] of newImages) await saveImage(new URL(file), bytes)
for (const [file, contents] of [[creditsFile, credits], [manifestFile, manifest]]) {
  const sorted = Object.fromEntries(Object.entries(contents).sort(([a], [b]) => a.localeCompare(b)))
  await saveImage(file, JSON.stringify(sorted, null, 2) + '\n')
}
for (const obsolete of obsoleteFiles) await unlink(new URL(obsolete))
console.log(`${count} new images, ${Object.keys(manifest).length} total; ${items.length - queue.length} previously cached among ${items.length} selected items`)
console.log(`${Object.values(credits).filter(credit => credit.license).length} images have machine-readable license details`)
