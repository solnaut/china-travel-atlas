import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { crc32, inflateSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { sample, verifyMedia } from './lib/media-test.mjs'

const candidates = [
  process.env.ATLAS_CHROMIUM_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
]
const executablePath = candidates.find(path => path && existsSync(path))
assert(existsSync('dist/index.html'), 'Run npm run build before the browser tests.')
const images = verifyMedia('public')
assert.deepEqual(verifyMedia('dist'), images)
console.log(`✓ ${images.length} WebP photos match the source and production manifests`)

const port = await new Promise((resolve, reject) => {
  const socket = createServer().listen(0, '127.0.0.1', () => {
    const { port } = socket.address()
    socket.close(error => error ? reject(error) : resolve(port))
  })
  socket.on('error', reject)
})
const origin = 'http://127.0.0.1:' + port
const base = (process.env.VITE_BASE_PATH || '/').replace(/\/?$/, '/')
const url = origin + base
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  stdio: 'inherit', windowsHide: true,
})
let browser
const failures = { external: [], console: [], page: [], local: [] }
const screenshots = Boolean(process.env.ATLAS_INSPECT)
if (screenshots) mkdirSync('dist/.inspection', { recursive: true })

try {
  let online = false
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      online = (await fetch(url, { signal: AbortSignal.timeout(500) })).ok
      if (online) break
    } catch { /* Vite may still be starting. */ }
    if (server.exitCode !== null) break
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  assert(online, 'Vite production preview did not start.')
  browser = await chromium.launch({ executablePath, headless: true })
  console.log('Headless Chromium ' + browser.version())
  await tripTimeline()
  await seasonBudgetHandoff()
  await protectUnreadableProgress()
  await desktop()
  await journalAndPlanning()
  await mobile()
  await clusters()
  for (const [name, items] of Object.entries(failures)) assert.deepEqual(items, [], name + ' browser errors or requests')
  console.log('Desktop + mobile: console errors 0, page errors 0, external requests 0, local HTTP errors 0')
} finally {
  await browser?.close()
  server.kill()
}

async function newPage(options) {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], ...options })
  await context.route('**/*', route => {
    const requestUrl = route.request().url()
    if (/^https?:/.test(requestUrl) && new URL(requestUrl).origin !== origin) {
      failures.external.push(requestUrl)
      return route.abort()
    }
    return route.continue()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6500)
  page.on('console', message => { if (message.type() === 'error') failures.console.push(message.text()) })
  page.on('pageerror', error => failures.page.push(error.message))
  page.on('response', response => { if (response.status() >= 400) failures.local.push(response.status() + ' ' + response.url()) })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.locator('.map-province').first().waitFor()
  return { page, context }
}

async function overflow(page) {
  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }))
  assert(sizes.document <= sizes.viewport && sizes.body <= sizes.viewport, 'Horizontal overflow: ' + JSON.stringify(sizes))
}

async function mapTransform(page) {
  return page.locator('.map-surface > g').first().evaluate(group => {
    const matrix = group.transform.baseVal.consolidate().matrix
    return { x: matrix.e, y: matrix.f, k: matrix.a }
  })
}

async function tripTimeline() {
  const { page, context } = await newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const dock = page.getByRole('region', { name: '逛吃行程画布' })
  const dialog = page.getByRole('dialog')
  const date = dock.getByLabel('出发日期', { exact: true })
  const time = name => dock.getByLabel(name + '计划时间', { exact: true })
  const palace = time('故宫博物院')
  const park = time('景山公园')
  const day = dock.locator('.trip-day').first()
  const download = async control => {
    const [received] = await Promise.all([page.waitForEvent('download', { timeout: 12000 }), control.click()])
    return received
  }
  const text = async control => readFileSync(await (await download(control)).path(), 'utf8')
  await page.getByRole('button', { name: /精选路线/ }).click()
  await dialog.locator('.library-card').filter({ hasText: '沿北京中轴走两天' })
    .getByRole('button', { name: '导入行程' }).click()
  await page.getByRole('button', { name: '关闭提示' }).click()
  assert.equal(await date.count(), 1, 'A trip needs a calendar date, not only numbered days')
  await date.fill('2027-12-31')
  assert.match(await dock.locator('.trip-day-heading').nth(1).textContent(), /2028-01-01/)
  await dock.getByLabel('门票季节').selectOption('offPeak')
  await palace.fill('09:00')
  await park.fill('12:30')
  assert.match(await day.textContent(), /13:00.*时间冲突 30 分钟/)
  assert.match(await day.textContent(), /1 处冲突/)
  await dock.getByLabel('故宫博物院单站备忘').fill('只给自己看的备忘')
  if (screenshots) await day.screenshot({ path: 'dist/.inspection/day-conflict.png' })
  await park.fill('13:30')
  assert.match(await day.textContent(), /余量 30 分钟/)
  assert.doesNotMatch(await day.textContent(), /时间冲突/)
  await dock.getByLabel('景山公园所属天数').selectOption('2')
  assert.equal(await dock.locator('.trip-day').nth(1).getByLabel('景山公园计划时间', { exact: true }).inputValue(), '13:30')
  assert.doesNotMatch(await dock.textContent(), /余量 30 分钟/)
  await dock.getByLabel('景山公园所属天数').selectOption('1')
  await dock.getByRole('button', { name: '景山公园上移' }).click()
  assert.equal(await day.locator('.stop-name').first().textContent(), '景山公园')
  assert.equal(await park.inputValue(), '13:30')
  assert.match(await day.textContent(), /时间冲突/)
  await dock.getByRole('button', { name: '景山公园下移' }).click()
  await park.fill('12:30')

  await day.getByRole('button', { name: '分享第 1 天' }).click()
  const preview = await dialog.locator('pre').textContent()
  assert.match(preview, /2027-12-31[\s\S]*09:00[\s\S]*故宫博物院[\s\S]*¥40[\s\S]*景山公园[\s\S]*时间冲突 30 分钟/)
  assert.doesNotMatch(preview, /只给自己看的备忘|晚餐到前门|2028-01-01|天坛公园|沿北京中轴走两天/)
  assert.equal(await text(dialog.getByRole('button', { name: '下载单日文本' })), preview)
  await page.keyboard.press('Escape')
  assert(await day.isVisible(), 'Escape closes the preview before the trip')
  await dock.getByRole('button', { name: '导出行程' }).click()
  const full = await text(dock.getByRole('button', { name: '下载 Markdown' }))
  for (const token of ['2027-12-31', '2028-01-01', '09:00', '时间冲突 30 分钟', '只给自己看的备忘']) {
    assert(full.includes(token))
    assert((await page.locator('.print-trip').textContent()).includes(token))
  }
  await page.emulateMedia({ media: 'print' })
  assert.equal((await page.pdf()).subarray(0, 4).toString(), '%PDF')
  await page.emulateMedia({ media: 'screen' })
  await dock.getByRole('button', { name: '导出行程' }).click()
  await assertPng(await download(dock.getByRole('button', { name: '保存行程长图 PNG' })), '山河寻味-沿北京中轴走两天.png')

  await page.getByRole('button', { name: '我的足迹与备份' }).click()
  const json = JSON.parse(await text(dialog.getByRole('button', { name: '导出个人数据 JSON' })))
  const active = json.savedTrips.find(trip => trip.id === json.activeTripId)
  assert.deepEqual([active.startDate, active.stops[0].scheduledTime, active.stops[1].scheduledTime],
    ['2027-12-31', '09:00', '12:30'])
  const restore = async value => {
    await dialog.getByLabel('导入方式').selectOption('replace')
    page.once('dialog', confirmation => confirmation.accept())
    await dialog.getByLabel('从 JSON 恢复数据').setInputFiles({
      name: '时间轴.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)),
    })
    await dialog.getByRole('status').waitFor()
    await dialog.getByRole('button', { name: '关闭弹窗' }).click()
  }
  const legacy = structuredClone(json)
  const oldTrip = legacy.savedTrips.find(trip => trip.id === legacy.activeTripId)
  oldTrip.startDate = '旧版日期'
  oldTrip.stops[0].scheduledTime = '25:70'
  await restore(legacy)
  assert.equal(await date.inputValue(), '')
  assert.equal(await palace.inputValue(), '')
  assert.match(await dock.textContent(), /原日期.*无法识别/)
  assert.match(await day.textContent(), /原时刻.*无法识别/)
  await page.getByRole('button', { name: '我的足迹与备份' }).click()
  await restore(json)
  await page.reload({ waitUntil: 'networkidle' })
  await dock.getByRole('button', { name: '展开行程' }).click()
  assert.equal(await date.inputValue(), '2027-12-31')
  assert.equal(await palace.inputValue(), '09:00')
  assert.match(await day.textContent(), /时间冲突 30 分钟/)
  assert.equal(await dock.getByLabel('门票季节').inputValue(), 'offPeak')
  await dock.getByRole('button', { name: '清除景山公园计划时间' }).click()
  assert.equal(await park.inputValue(), '')
  assert.doesNotMatch(await day.textContent(), /时间冲突/)
  await dock.getByRole('button', { name: '清除出发日期' }).click()
  assert.equal(await day.getByRole('heading').first().textContent(), 'Day 1')
  await overflow(page)
  await context.close()

  const phone = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  const mobile = phone.page
  await mobile.getByRole('button', { name: /精选路线/ }).tap()
  await mobile.locator('.library-card').filter({ hasText: '沿北京中轴走两天' }).getByRole('button', { name: '导入行程' }).tap()
  const panel = mobile.locator('.dock-panel')
  await mobile.getByRole('button', { name: '关闭提示' }).tap()
  await panel.getByLabel('出发日期', { exact: true }).fill('2028-02-28')
  await panel.getByLabel('故宫博物院计划时间', { exact: true }).fill('09:00')
  await panel.getByLabel('景山公园计划时间', { exact: true }).fill('12:30')
  assert.match(await panel.textContent(), /时间冲突 30 分钟[\s\S]*2028-02-29/)
  assert(await panel.evaluate(node => node.scrollWidth <= node.clientWidth), 'No horizontal timeline scrolling')
  if (screenshots) {
    await panel.locator('.trip-day').first().evaluate(node => node.scrollIntoView({ block: 'start' }))
    await mobile.screenshot({ path: 'dist/.inspection/mobile-timeline.png' })
  }
  await panel.getByRole('button', { name: '分享第 1 天' }).tap()
  await mobile.getByRole('dialog').getByText(/时间冲突 30 分钟/).waitFor()
  if (screenshots) await mobile.screenshot({ path: 'dist/.inspection/mobile-day-share.png' })
  await overflow(mobile)
  await mobile.getByRole('button', { name: '返回调整' }).tap()
  await mobile.setViewportSize({ width: 320, height: 640 })
  assert(await panel.evaluate(node => node.scrollWidth <= node.clientWidth), 'No overflow even at 320px')
  await overflow(mobile)
  await phone.context.close()
  console.log('✓ editable dates and times, conflict recovery, private day preview, exports, backup migration and mobile')
}

async function seasonBudgetHandoff() {
  const { page, context } = await newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const dock = page.getByRole('region', { name: '逛吃行程画布' })
  const season = dock.getByLabel('门票季节')
  const sidebar = page.getByRole('complementary', { name: '探索景点与美食' })
  const card = sidebar.locator('[data-place-id="bj-palace"]')
  const detail = page.locator('.detail-drawer')
  await page.locator('.map-province[aria-label="聚焦北京市"]').press('Enter')
  await sidebar.getByLabel('预算筛选').selectOption('50')
  assert.equal(await card.count(), 0, 'The catalog peak price exceeds this budget')
  await season.selectOption('offPeak')
  assert.equal(await card.count(), 1, 'Off-peak planning should include the palace within ¥50 per person')
  assert.equal(await card.locator('.place-price').textContent(), '¥40')
  await page.locator('.cluster').first().press('Enter')
  const clusterItem = page.locator('.cluster-place').filter({ hasText: '故宫博物院' })
  assert.match(await clusterItem.textContent(), /¥40/)
  await season.selectOption('peak')
  assert.equal(await clusterItem.count(), 0, 'A filtered-out stop must not remain in an open cluster')
  await season.selectOption('offPeak')
  const open = card.getByRole('button', { name: '查看故宫博物院详情' })
  await open.hover()
  const pin = page.getByRole('button', { name: '地图地点 故宫博物院' })
  assert.equal(await pin.locator('strong').textContent(), '¥40')
  await open.click()
  assert.equal(await detail.locator('.detail-title strong').textContent(), '¥40')
  assert.match(await detail.locator('.cost-grid > div').first().textContent(), /淡季预估.*¥40/)
  assert.match(await detail.locator('.related-card').filter({ hasText: '天坛公园' }).textContent(), /¥28/)
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('button', { name: '对比' }).click()
  await detail.getByRole('button', { name: '关闭详情' }).click()
  await page.getByRole('button', { name: '开始对比' }).click()
  const prices = page.getByRole('dialog').locator('tbody tr').nth(1)
  assert.match(await prices.textContent(), /淡季预估¥40.*旺季门票 ¥60/)
  await page.keyboard.press('Escape')
  await dock.getByLabel('出行人数').selectOption('3')
  assert.match(await dock.locator('.dock-budget').textContent(), /人均预估¥40同行 ¥120/)
  assert.equal(await card.count(), 1, 'Party size must not change a per-person budget')
  await dock.getByRole('button', { name: '展开行程' }).click()
  const trips = dock.getByLabel('切换行程')
  const previous = await trips.inputValue()
  await dock.getByRole('button', { name: '新建' }).click()
  assert.equal(await card.count(), 0, 'New trips use the default peak estimate')
  await trips.selectOption(previous)
  assert.equal(await card.locator('.place-price').textContent(), '¥40')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('searchbox').fill('故宫博物院')
  await page.getByRole('searchbox').press('Enter')
  assert.equal(await detail.locator('.detail-title strong').textContent(), '¥40')
  await overflow(page)
  await context.close()
  console.log('✓ seasonal per-person budget follows active trip across map, list, details, comparison and mobile reload')
}

async function protectUnreadableProgress() {
  const { page, context } = await newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const seed = value => page.evaluate(raw => localStorage.setItem('shanhe-atlas-progress', raw), value)
  const saved = () => page.evaluate(() => localStorage.getItem('shanhe-atlas-progress'))
  const changeTheme = async (name, id) => {
    const palette = page.getByRole('button', { name: '切换主题与封面' })
    await palette.click()
    await page.getByRole('button', { name }).click()
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, id)
    await palette.click()
  }
  const original = '  {"version":2,"notesById":{"bj-palace":"未完的笔记"\n'
  await seed(original)
  await page.reload({ waitUntil: 'networkidle' })
  await changeTheme(/暗夜星图/, 'nightmap')
  assert.equal(await saved(), original, 'A preference edit must not overwrite unreadable local data')
  const warning = page.locator('.storage-message')
  assert.match(await warning.textContent(), /暂停自动保存/)
  await warning.getByRole('button', { name: '打开备份' }).click()
  const dialog = page.getByRole('dialog')
  const mode = dialog.getByLabel('导入方式')
  assert.equal(await mode.inputValue(), 'replace')
  assert(await mode.isDisabled(), 'Cannot merge into an unreadable record')
  const download = async name => {
    const result = page.waitForEvent('download')
    await dialog.getByRole('button', { name }).click()
    return readFileSync(await (await result).path(), 'utf8')
  }
  assert.equal(await download('导出本机原始记录'), original)
  const temporary = await download('导出临时记录 JSON')
  assert.equal(JSON.parse(temporary).theme, 'nightmap')
  await overflow(page)

  const input = dialog.getByLabel('从 JSON 恢复数据')
  const restore = async (data, accept) => {
    const prompt = page.waitForEvent('dialog')
    const submit = input.setInputFiles({ name: '备份.json', mimeType: 'application/json', buffer: Buffer.from(data) })
    const confirmation = await prompt
    if (accept) await confirmation.accept()
    else await confirmation.dismiss()
    await submit
  }
  await restore(temporary, false)
  assert.equal(await saved(), original, 'Cancelling must leave the original untouched')
  await restore('{}', true)
  await dialog.getByRole('alert').waitFor()
  assert.equal(await saved(), original, 'Invalid imports must not remove protection')
  await seed('another tab updated this record')
  await restore(temporary, true)
  await dialog.getByText(/记录已变化/).waitFor()
  assert.equal(await saved(), 'another tab updated this record')
  await seed(original)
  // Fail a single browser storage write without filling the device's actual quota.
  await page.evaluate(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'shanhe-atlas-progress') return save.call(this, key, value)
      Storage.prototype.setItem = save
      throw new DOMException('Storage full', 'QuotaExceededError')
    }
  })
  await restore(temporary, true)
  await dialog.getByText(/存储空间不足/).waitFor()
  assert.equal(await saved(), original)
  assert(await mode.isDisabled())
  await restore(temporary, true)
  await dialog.getByRole('status').waitFor()
  assert.equal(JSON.parse(await saved()).theme, 'nightmap')
  assert(await mode.isEnabled())
  assert.equal(await warning.count(), 0)
  await dialog.getByRole('button', { name: '关闭弹窗' }).click()
  await changeTheme(/千里江山/, 'song')
  await page.reload({ waitUntil: 'networkidle' })
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'song', 'Autosave resumes after recovery')
  await seed('')
  await page.reload({ waitUntil: 'networkidle' })
  await changeTheme(/烟火胶片/, 'film')
  assert.equal(await saved(), '', 'An empty record is not a missing record')
  await seed(temporary)
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem
    Storage.prototype.getItem = function (key) {
      if (key !== 'shanhe-atlas-progress') return get.call(this, key)
      Storage.prototype.getItem = get
      throw new DOMException('Access denied', 'SecurityError')
    }
  })
  await page.reload({ waitUntil: 'networkidle' })
  await changeTheme(/千里江山/, 'song')
  assert.equal(await saved(), temporary, 'A read error must not allow a subsequent write')
  await warning.getByRole('button', { name: '打开备份' }).click()
  assert(await input.isDisabled())
  assert.equal(await dialog.getByRole('button', { name: '导出本机原始记录' }).count(), 0)
  assert.equal(JSON.parse(await download('导出临时记录 JSON')).theme, 'song')
  await context.close()
  console.log('✓ unreadable records stay protected through edits, exports, cancelled and invalid restores')
}

async function desktop() {
  const { page, context } = await newPage({ viewport: { width: 1440, height: 900 } })
  assert.equal(await page.locator('.map-province').count(), 34)
  assert.equal(await page.locator('.map-inset').count(), 1)
  assert.match(await page.locator('.catalog-count').textContent(), /34 省 · 129 景 · 130 味/)
  await overflow(page)
  if (screenshots) await page.screenshot({ path: 'dist/.inspection/desktop.png' })
  await page.getByRole('button', { name: '切换主题与封面' }).click()
  for (const [name, id] of [['暗夜星图', 'nightmap'], ['千里江山', 'song'], ['烟火胶片', 'film'], ['晴川杂志', 'magazine']]) {
    await page.getByRole('button', { name: new RegExp(name) }).click()
    await page.waitForFunction(id => document.documentElement.dataset.theme === id, id)
    await overflow(page)
    if (screenshots && id !== 'magazine') await page.screenshot({ path: 'dist/.inspection/' + id + '.png' })
  }
  await page.getByRole('button', { name: '插画', exact: true }).click()
  assert.equal(await page.locator('.place-card .artwork img').count(), 0)
  await page.getByRole('button', { name: '实景图', exact: true }).click()
  await page.getByRole('button', { name: '切换主题与封面' }).click()
  console.log('✓ four themes, both cover modes, 34 provinces and South China Sea inset')

  const surface = page.locator('.map-surface')
  const board = await surface.boundingBox()
  const anchor = { x: board.width * .49, y: board.height * .42 }
  const transform = () => mapTransform(page)
  await page.mouse.move(board.x + anchor.x, board.y + anchor.y)
  await page.mouse.wheel(0, -240)
  await page.waitForFunction(() => document.querySelector('.map-surface g').transform.baseVal.consolidate().matrix.a > 1)
  const zoomed = await transform()
  assert(Math.abs((anchor.x - zoomed.x) / zoomed.k - anchor.x) < 1)
  assert(Math.abs((anchor.y - zoomed.y) / zoomed.k - anchor.y) < 1)
  await page.mouse.move(board.x + 45, board.y + 250)
  await page.mouse.down()
  await page.mouse.move(board.x + 85, board.y + 280, { steps: 5 })
  await page.mouse.up()
  assert(Math.abs((await transform()).x - zoomed.x - 40) < 1)
  await page.getByRole('button', { name: '重置全国' }).click()
  await page.waitForFunction(() => document.querySelector('.map-surface g').transform.baseVal.consolidate().matrix.a === 1)
  const pointer = await surface.evaluate(svg => {
    const box = svg.getBoundingClientRect()
    for (let y = 160; y < box.height - 100; y += 8) {
      for (let x = box.width * .27; x < box.width * .75; x += 8) {
        if (document.elementFromPoint(box.x + x, box.y + y)?.matches('.map-province')) return { x, y }
      }
    }
    throw new Error('No unobstructed province surface for double-click test')
  })
  const initial = await transform()
  await page.mouse.dblclick(board.x + pointer.x, board.y + pointer.y)
  await page.waitForFunction(() => Math.abs(document.querySelector('.map-surface > g').transform.baseVal.consolidate().matrix.a - 1.85) < .001)
  const doubled = await transform()
  assert(Math.abs((pointer.x - doubled.x) / doubled.k - (pointer.x - initial.x) / initial.k) < 2)
  assert(Math.abs((pointer.y - doubled.y) / doubled.k - (pointer.y - initial.y) / initial.k) < 2)
  assert(!(await page.locator('.province-filter').isVisible()), 'Double-click must not select a province')
  await page.mouse.wheel(0, -4000)
  await page.waitForFunction(() => document.querySelector('.map-surface > g').transform.baseVal.consolidate().matrix.a === 12)
  for (const [x, y] of [[-1500, -1000], [2500, 1700]]) {
    await page.mouse.move(board.x + 50, board.y + 250)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 5 })
    await page.mouse.up()
    assert(await surface.evaluate(svg => {
      const box = svg.getBoundingClientRect()
      for (let y = 28; y < box.height - 28; y += 8) {
        for (let x = 28; x < box.width - 28; x += 8) {
          if (document.elementFromPoint(box.x + x, box.y + y)?.matches('.map-province')) return true
        }
      }
      return false
    }), 'Extreme drag must leave country geometry in the viewport')
  }
  await page.getByRole('button', { name: '重置全国' }).click()
  await page.waitForFunction(() => document.querySelector('.map-surface g').transform.baseVal.consolidate().matrix.a === 1)

  const stock = page.getByRole('button', { name: /^浙江省 ·/ })
  if (await stock.count()) await stock.click()
  else await page.locator('[data-province="浙江省"]').press('Enter')
  await page.locator('.province-filter').getByText('浙江省').waitFor()
  await page.waitForFunction(() => document.querySelector('.map-surface g').getAttribute('transform').includes('scale(2.2)') ||
    Number(document.querySelector('.map-surface g').getAttribute('transform').match(/scale\((.+)\)/)[1]) > 2.2)
  const sidebar = page.getByRole('complementary', { name: '探索景点与美食' })
  const westLake = sidebar.getByRole('button', { name: '查看杭州西湖详情' })
  await westLake.hover()
  await page.getByRole('button', { name: '地图地点 杭州西湖' }).waitFor()
  await westLake.click()
  const detail = page.locator('.detail-drawer')
  await detail.getByRole('heading', { name: '透明花费' }).waitFor()
  const photo = detail.locator(`img[src="${base}${sample}"]`).first()
  await photo.waitFor()
  assert(await photo.evaluate(async image => { await image.decode(); return image.naturalWidth > 0 }))
  const attribution = page.getByRole('link', { name: '图片来源' })
  assert.equal(await attribution.getAttribute('href'), base + 'media/credits.json')
  const credit = await page.request.get(url + 'media/credits.json')
  assert(credit.ok())
  assert.equal((await credit.json())['zj-westlake'].path, '/' + sample)
  await detail.getByRole('button', { name: '去过' }).click()
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('textbox', { name: '我的私人笔记' }).fill('带上相机去看清晨西湖。')
  const addedImage = 'public/' + sample
  await detail.getByLabel('上传个人照片').setInputFiles(addedImage)
  await detail.getByText('照片已保存。', { exact: true }).waitFor()
  const dimensions = await detail.locator('img[src^="data:"]').evaluate(async image => {
    await image.decode()
    return [image.naturalWidth, image.naturalHeight]
  })
  assert(Math.max(...dimensions) <= 720)
  if (screenshots) await page.screenshot({ path: 'dist/.inspection/detail.png' })
  const firstFood = detail.locator('.related-card.food').first()
  await firstFood.click()
  await detail.getByRole('heading', { name: '寻味概览' }).waitFor()
  await detail.getByRole('button', { name: '吃过' }).click()
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('button', { name: '返回上一处' }).click()
  await detail.getByRole('heading', { name: '杭州西湖', exact: true }).waitFor()
  assert.equal(await detail.getByRole('textbox', { name: '我的私人笔记' }).inputValue(), '带上相机去看清晨西湖。')
  await detail.getByRole('button', { name: '关闭详情' }).click()
  await overflow(page)
  console.log('✓ province drilldown, photo-price pin, attraction/food drawer history, photo compression and note')

  await sidebar.getByRole('button', { name: '查看灵隐飞来峰详情' }).click()
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('button', { name: '关闭详情' }).click()
  const dock = page.getByRole('region', { name: '逛吃行程画布' })
  await dock.getByRole('button', { name: '展开行程' }).click()
  await page.waitForFunction(() => {
    const dockTop = document.querySelector('.trip-dock').getBoundingClientRect().top
    const stops = [...document.querySelectorAll('.route-number')]
    return stops.length === 3 && stops.every(stop => stop.getBoundingClientRect().bottom < dockTop)
  })
  await dock.locator('.trip-options').getByRole('button', { name: '顺路排序' }).click()
  await dock.getByRole('status').getByText(/节省 .* km/).waitFor()
  assert.equal(await dock.locator('.trip-stop').count(), 3)
  await dock.getByRole('button', { name: '加一天' }).click()
  await dock.getByLabel('灵隐飞来峰所属天数').selectOption('2')
  await dock.getByLabel('灵隐飞来峰单站备忘').fill('早到')
  await dock.getByRole('button', { name: '导出行程' }).click()
  const markdownEvent = page.waitForEvent('download')
  await dock.getByRole('button', { name: '下载 Markdown' }).click()
  assert.match((await markdownEvent).suggestedFilename(), /\.md$/)
  await dock.getByRole('button', { name: '导出行程' }).click()
  await dock.getByRole('button', { name: '复制 Markdown' }).click()
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /## Day 2[\s\S]*灵隐飞来峰[\s\S]*早到/)
  await page.emulateMedia({ media: 'print' })
  assert(await page.locator('.print-trip').isVisible())
  assert(!(await page.locator('.atlas').isVisible()))
  assert.equal((await page.pdf()).subarray(0, 4).toString(), '%PDF')
  await page.emulateMedia({ media: 'screen' })
  await dock.getByRole('button', { name: '收起行程' }).click()
  await page.getByRole('searchbox').fill('故宫博物院')
  await page.getByRole('searchbox').press('Enter')
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('button', { name: '关闭详情' }).click()
  await dock.getByRole('button', { name: '展开行程' }).click()
  const mileage = page.locator('.map-route-distance').first()
  await mileage.waitFor()
  assert.match(await mileage.textContent(), /\d+ km/)
  const dayOne = page.locator('.map-route-line[data-day="1"]').first()
  const dayTwo = page.locator('.map-route-line[data-day="2"]').first()
  const stroke = path => path.evaluate(element => getComputedStyle(element).stroke)
  assert.notEqual(await stroke(dayOne), await stroke(dayTwo))
  assert.equal(await dayTwo.evaluate(element => getComputedStyle(element).animationName), 'route-flow')
  await dock.getByRole('button', { name: '收起行程' }).click()

  await page.getByRole('button', { name: /精选路线/ }).click()
  let dialog = page.getByRole('dialog')
  assert.equal(await dialog.locator('.library-card').count(), 13)
  await dialog.getByRole('button', { name: '地图预览' }).first().click()
  await page.locator('.route-preview').waitFor()
  await page.locator('.map-route-line[data-day]').first().waitFor({ state: 'attached' })
  await page.getByRole('button', { name: '关闭路线预览' }).click()
  await page.getByRole('button', { name: /精选路线/ }).click()
  await dialog.getByRole('button', { name: '导入行程' }).first().click()
  assert.equal(await dock.locator('.trip-stop').count(), 5)
  await dock.getByRole('button', { name: '收起行程' }).click()
  console.log('✓ add/reorder trip stops, optimize route, preview/import curated route, Markdown download/copy and PDF print rendering')

  await page.getByRole('button', { name: '收录宝藏' }).click()
  await dialog.getByRole('button', { name: '美食', exact: true }).click()
  await dialog.getByLabel('名称', { exact: true }).fill('手作桂花糯米糍')
  await dialog.getByLabel('省份', { exact: true }).selectOption('浙江省')
  await dialog.getByLabel('复用城市坐标').selectOption({ label: '杭州' })
  await dialog.getByLabel('分类', { exact: true }).fill('糕点')
  await dialog.getByLabel('人均价格（元）', { exact: true }).fill('16')
  await dialog.getByLabel('简介', { exact: true }).fill('桂花糖香，趁热尝。')
  await dialog.getByLabel('点单贴士').fill('来份小碗')
  await dialog.getByLabel('避坑提醒').fill('过午可能售罄')
  await dialog.getByRole('button', { name: '保存宝藏' }).click()
  await detail.getByRole('heading', { name: '手作桂花糯米糍', exact: true }).waitFor()
  await detail.getByRole('button', { name: '想吃' }).click()
  await detail.getByRole('button', { name: '吃过' }).click()
  await detail.getByRole('button', { name: '关闭详情' }).click()
  await sidebar.getByRole('button', { name: '查看手作桂花糯米糍详情' }).waitFor()
  await page.getByRole('button', { name: '视野联动筛选' }).click()
  await sidebar.getByText('视野联动', { exact: true }).waitFor()
  await page.getByRole('button', { name: '视野联动筛选' }).click()
  await page.getByRole('button', { name: '我的足迹与备份' }).click()
  await dialog.getByRole('button', { name: '浙江省 已点亮' }).waitFor()
  assert.equal(await dialog.getByRole('progressbar', { name: '全国省份点亮进度' }).getAttribute('value'), '1')
  const backupEvent = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '导出个人数据 JSON' }).click()
  const backup = await backupEvent
  assert.match(backup.suggestedFilename(), /\.json$/)
  await dialog.getByLabel('从 JSON 恢复数据').setInputFiles(await backup.path())
  await dialog.getByRole('status').getByText('已合并 · 新增 0 条打卡、0 条心愿、0 处宝藏、0 份行程。').waitFor()
  await dialog.getByRole('button', { name: '关闭弹窗' }).click()
  await page.reload({ waitUntil: 'networkidle' })
  await page.getByRole('searchbox').fill('长沙')
  await page.getByRole('searchbox').press('Enter')
  await page.waitForFunction(() => document.querySelector('.map-surface > g').transform.baseVal.consolidate().matrix.a > 8.9)
  assert(await page.getByRole('button', { name: '地图地点 橘子洲' }).isVisible())
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (let step = 0; step < 4; step++) await page.getByRole('button', { name: '缩小地图' }).click()
  assert((await mapTransform(page)).k < 2.2)
  assert(await page.getByRole('button', { name: '地图地点 橘子洲' }).isVisible())
  assert.equal(await page.locator('.cluster').count(), 0, 'Small search result sets should show individual photo pins')
  assert(!(await detail.isVisible()), 'A partial search should not open a detail drawer')
  await page.getByRole('button', { name: '重置全国' }).click()
  await page.getByRole('searchbox').fill('手作桂花糯米糍')
  await page.getByRole('searchbox').press('Enter')
  await detail.getByRole('heading', { name: '手作桂花糯米糍', exact: true }).waitFor()
  await detail.getByRole('button', { name: '关闭详情' }).click()
  await page.getByRole('button', { name: '盲盒飞跃' }).click()
  await page.locator('.atlas-toast').getByText(/飞往/).waitFor()
  await detail.getByRole('heading', { name: '手作桂花糯米糍', exact: true }).waitFor()
  await overflow(page)
  console.log('✓ custom treasure, viewport filtering, footprint and backup recovery across reload, exact search and blind box')
  await context.close()
}

async function assertPng(download, filename) {
  assert.equal(download.suggestedFilename(), filename)
  const png = readFileSync(await download.path())
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16), 960)
  assert(png.readUInt32BE(20) > 900)
  let dataBytes = 0
  const idat = []
  let offset = 8
  while (offset < png.length) {
    const size = png.readUInt32BE(offset)
    const kind = png.toString('ascii', offset + 4, offset + 8)
    assert(!['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(kind), 'Unexpected PNG metadata: ' + kind)
    assert.equal(crc32(png.subarray(offset + 4, offset + 8 + size)), png.readUInt32BE(offset + 8 + size))
    if (kind === 'IDAT') {
      dataBytes += size
      idat.push(png.subarray(offset + 8, offset + 8 + size))
    }
    offset += size + 12
  }
  assert.equal(offset, png.length)
  assert.equal(png.toString('ascii', offset - 8, offset - 4), 'IEND')
  assert(dataBytes > 1000)
  const channels = png[25] === 2 ? 3 : 4
  assert.equal(inflateSync(Buffer.concat(idat)).length, (png.readUInt32BE(16) * channels + 1) * png.readUInt32BE(20))
  return png
}

async function journalAndPlanning() {
  const { page, context } = await newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  const snapshot = () => page.evaluate(() => JSON.parse(localStorage.getItem('shanhe-atlas-progress')))
  const search = page.getByRole('searchbox')
  const dialog = page.getByRole('dialog')
  const detail = page.locator('.detail-drawer')
  const dock = page.getByRole('region', { name: '逛吃行程画布' })
  const tray = page.getByRole('complementary', { name: '已选对比地点' })
  const open = async name => {
    await search.fill(name)
    await search.press('Enter')
    await detail.getByRole('heading', { name, exact: true }).waitFor()
  }
  await page.keyboard.press('/')
  assert(await search.evaluate(element => document.activeElement === element))
  await search.press('/')
  assert.equal(await search.inputValue(), '/')
  await search.press('Escape')
  await page.getByRole('button', { name: '山河寻味 · 返回全国' }).click()
  await page.getByRole('button', { name: '收录宝藏' }).click()
  const form = page.getByRole('dialog', { name: '收录我的宝藏' })
  assert.equal(await form.locator('.art-choice').count(), 8)
  await form.getByRole('button', { name: '美食', exact: true }).click()
  assert.equal(await form.locator('.art-choice').count(), 8)
  await form.getByRole('button', { name: '景点', exact: true }).click()
  await form.getByRole('button', { name: '湖泊', exact: true }).click()
  await form.getByLabel('名称', { exact: true }).fill('湖畔测试宝藏')
  await form.getByRole('combobox', { name: '城市', exact: true }).fill('杭州')
  await form.getByLabel('分类', { exact: true }).fill('湖畔步道')
  await form.getByLabel('游玩动线').fill('先看水面\n再走木道')
  await form.getByLabel('上传宝藏照片').setInputFiles('public/' + sample)
  await form.getByRole('img', { name: '待收录照片' }).waitFor()
  await form.getByRole('button', { name: '在地图上点选' }).click()
  await page.getByText('点击地图拾取位置（可先缩放拖拽）').waitFor()
  assert(!(await form.isVisible()))
  await page.keyboard.press('Escape')
  assert.equal(await form.getByLabel('名称', { exact: true }).inputValue(), '湖畔测试宝藏')
  await form.getByRole('button', { name: '在地图上点选' }).click()
  const board = await page.locator('.map-surface').boundingBox()
  await page.mouse.move(board.x + 120, board.y + 275)
  await page.mouse.down()
  await page.mouse.move(board.x + 152, board.y + 295, { steps: 4 })
  await page.mouse.up()
  assert(!(await form.isVisible()), 'Dragging must not pick a point')
  await page.getByRole('button', { name: '重置全国' }).click()
  await page.getByRole('button', { name: '放大地图' }).click()
  const zhejiang = page.locator('path[data-province="浙江省"]')
  await zhejiang.click()
  assert.equal(await form.getByLabel('省份', { exact: true }).inputValue(), '浙江省')
  const longitude = await form.getByLabel('经度').inputValue()
  const latitude = await form.getByLabel('纬度').inputValue()
  assert.match(longitude, /^\d{3}\.\d{3}$/)
  assert.match(latitude, /^\d{2}\.\d{3}$/)
  assert(Number(longitude) > 118 && Number(longitude) < 123)
  assert(Number(latitude) > 27 && Number(latitude) < 32)
  assert.equal(await form.getByLabel('游玩动线').inputValue(), '先看水面\n再走木道')
  assert(await form.getByRole('img', { name: '待收录照片' }).isVisible())
  await form.getByRole('button', { name: '保存宝藏' }).click()
  await detail.getByRole('heading', { name: '湖畔测试宝藏' }).waitFor()
  await detail.getByRole('button', { name: '去过' }).click()
  await detail.getByRole('button', { name: '想去' }).click()
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('button', { name: '对比' }).click()
  await detail.getByLabel('我的私人笔记').fill('保留我的湖边笔记')
  const id = (await snapshot()).customPlaces[0].id
  await detail.getByRole('button', { name: '编辑', exact: true }).click()
  await dialog.getByRole('img', { name: '待收录照片' }).waitFor()
  await dialog.getByLabel('名称', { exact: true }).fill('湖畔宝藏新名字')
  await dialog.getByLabel('经度').fill('120.222')
  await dialog.getByRole('button', { name: '保存宝藏' }).click()
  await detail.getByRole('heading', { name: '湖畔宝藏新名字' }).waitFor()
  const edited = await snapshot()
  assert.deepEqual(edited.customPlaces.map(place => [place.id, place.name, place.illustrationKind, place.coords[0]]),
    [[id, '湖畔宝藏新名字', 'lake', 120.222]])
  assert(edited.customImagesById[id].startsWith('data:image/'))
  assert.equal(edited.notesById[id], '保留我的湖边笔记')
  assert(edited.savedTrips[0].stops.some(stop => stop.placeId === id))
  await detail.getByRole('button', { name: '恢复默认图' }).click()
  await detail.getByText('已恢复默认图。').waitFor()
  assert.equal((await snapshot()).customImagesById[id], undefined)
  console.log('✓ journal: 16 artwork choices, drag-safe zoomed picking, intact draft/photo, editing preserves links, restore default cover')

  await open('故宫博物院')
  await detail.getByText('★ 4.9', { exact: true }).waitFor()
  await detail.getByText(/最佳季节/).waitFor()
  await detail.getByRole('button', { name: '对比' }).click()
  await open('大足石刻宝顶山')
  await detail.getByRole('button', { name: '对比' }).click()
  await open('重庆牛油火锅')
  await detail.getByRole('button', { name: '对比' }).click()
  await page.getByText(/最多对比 3 处/).waitFor()
  assert.match(await tray.textContent(), /3\/3/)
  await tray.getByRole('button', { name: '开始对比' }).click()
  assert.equal(await dialog.getByRole('columnheader').count(), 3)
  await dialog.getByText('淡季门票 ¥40', { exact: true }).waitFor()
  await dialog.getByText('抢票难度', { exact: true }).first().waitFor()
  const palaceColumn = dialog.locator('tfoot td').nth(1)
  await palaceColumn.getByRole('button', { name: '行程', exact: true }).click()
  await palaceColumn.getByRole('button', { name: '已加行程' }).waitFor()
  await dialog.locator('tfoot td').nth(2).getByRole('button', { name: '行程', exact: true }).click()
  await overflow(page)
  await page.keyboard.press('Escape')
  assert(!(await dialog.isVisible()))
  assert(await detail.isVisible(), 'Escape closes compare first')
  await page.keyboard.press('Escape')
  assert(!(await detail.isVisible()))
  await dock.getByLabel('门票季节').selectOption('offPeak')
  await dock.getByLabel('出行人数').selectOption('3')
  assert.match(await dock.locator('.dock-budget').textContent(), /人均预估¥140同行 ¥420/)
  await dock.getByRole('button', { name: '展开行程' }).click()
  await dock.getByText('含跨城移动', { exact: true }).waitFor()
  await dock.getByRole('button', { name: '智能分天' }).click()
  await dock.getByText('已按约 8 小时分成 2 天。').waitFor()
  assert.equal(await dock.locator('.trip-day').count(), 2)
  await dock.getByLabel('故宫博物院单站备忘').fill('沿中轴看宫殿与院落。'.repeat(380))
  await dock.getByRole('button', { name: '导出行程' }).click()
  const tripEvent = page.waitForEvent('download')
  await dock.getByRole('button', { name: '保存行程长图 PNG' }).click()
  const tripPng = await assertPng(await tripEvent, '山河寻味-我的逛吃计划.png')
  assert(tripPng.readUInt32BE(20) > 4096, 'A wrapped long note must grow the poster')
  await page.emulateMedia({ media: 'print' })
  assert.match(await page.locator('.print-trip').textContent(), /淡季 · 3 人[\s\S]+人均 ¥140 · 同行总计 ¥420/)
  await page.emulateMedia({ media: 'screen' })
  await page.keyboard.press('Escape')
  assert(!(await dock.locator('.dock-panel').isVisible()))
  console.log('✓ cap-3 comparison, Escape layers, seasonal group budget, cross-city alert, smart day split, printable trip and 960px PNG')

  await page.getByRole('button', { name: '我的足迹与备份' }).click()
  const imported = { ...await snapshot(), theme: 'nightmap', visitedAttractionIds: [id, 'bj-palace'],
    notesById: { [id]: '不覆盖本机笔记', 'bj-palace': '新增笔记' }, favoriteFoodIds: ['bj-duck'] }
  const json = { name: '导入.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) }
  await dialog.getByLabel('从 JSON 恢复数据').setInputFiles(json)
  await dialog.getByText('已合并 · 新增 1 条打卡、1 条心愿、0 处宝藏、0 份行程。').waitFor()
  const merged = await snapshot()
  assert.equal(merged.notesById[id], '保留我的湖边笔记')
  assert.equal(merged.notesById['bj-palace'], '新增笔记')
  assert.equal(merged.theme, 'magazine')
  const posterEvent = page.waitForEvent('download')
  await dialog.getByRole('button', { name: '保存足迹海报 PNG' }).click()
  await assertPng(await posterEvent, '山河寻味-中国足迹海报.png')
  await dialog.getByLabel('导入方式').selectOption('replace')
  page.once('dialog', confirmation => confirmation.accept())
  await dialog.getByLabel('从 JSON 恢复数据').setInputFiles(json)
  await dialog.getByText('个人备份已覆盖恢复。').waitFor()
  assert.equal((await snapshot()).theme, 'nightmap')
  await page.keyboard.press('Escape')
  await open('湖畔宝藏新名字')
  await detail.getByRole('button', { name: '对比' }).click()
  await detail.getByLabel('上传个人照片').setInputFiles('public/' + sample)
  await detail.getByRole('button', { name: '恢复默认图' }).waitFor()
  const consent = page.waitForEvent('dialog')
  const deleting = detail.getByRole('button', { name: '删除', exact: true }).click()
  await (await consent).accept()
  await deleting
  assert(!(await detail.isVisible()))
  assert(!(await tray.isVisible()))
  const deleted = await snapshot()
  assert(!JSON.stringify(deleted).includes(id), 'Delete must clear every persisted reference')
  await overflow(page)
  console.log('✓ merge and replace JSON, no PNG metadata, delete cascades through all references, comparison clears')
  await context.close()
}

async function mobile() {
  const { page, context } = await newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  })
  await overflow(page)
  if (screenshots) await page.screenshot({ path: 'dist/.inspection/mobile.png' })
  const cdp = await context.newCDPSession(page)
  const surface = await page.locator('.map-surface').boundingBox()
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: surface.y + surface.height * .56 }],
  })
  await touch('touchStart', 13)
  await touch('touchMove', 34)
  await touch('touchMove', 61)
  await touch('touchEnd')
  await page.waitForFunction(() =>
    document.querySelector('.map-surface g').transform.baseVal.consolidate().matrix.e > 30)
  // Chromium can suppress a synthetic tap sent immediately after a pan.
  const reset = page.getByRole('button', { name: '重置全国' })
  await reset.press('Enter')
  await page.waitForFunction(() => Math.abs(document.querySelector('.map-surface g').transform.baseVal.consolidate().matrix.e) < .01)
  const touchY = surface.y + surface.height * .54
  const pair = (type, left, right, dy = 0) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ id: 1, x: left, y: touchY + dy }, { id: 2, x: right, y: touchY + dy }],
  })
  await pair('touchStart', 65, 155)
  await pair('touchMove', 37, 205, 20)
  await page.waitForFunction(() => document.querySelector('.map-surface g').transform.baseVal.consolidate().matrix.a > 1.6)
  const pinched = await mapTransform(page)
  assert(Math.abs(pinched.k - 168 / 90) < .02)
  assert(Math.abs((121 - surface.x - pinched.x) / pinched.k - (110 - surface.x)) < 2)
  assert(Math.abs((touchY + 20 - surface.y - pinched.y) / pinched.k - (touchY - surface.y)) < 2)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd', touchPoints: [{ id: 2, x: 205, y: touchY + 20 }],
  })
  assert.deepEqual(await mapTransform(page), pinched, 'Lifting one finger must keep the pinch view')
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ id: 1, x: 61, y: touchY + 34 }],
  })
  await page.waitForFunction(expected => {
    const matrix = document.querySelector('.map-surface > g').transform.baseVal.consolidate().matrix
    return Math.abs(matrix.e - expected.x - 24) < 1 && Math.abs(matrix.f - expected.y - 14) < 1 &&
      Math.abs(matrix.a - expected.k) < .01
  }, pinched)
  await pair('touchEnd')
  assert(!(await page.locator('.province-filter').isVisible()), 'A pinch must never select a province')
  await reset.press('Enter')
  await page.getByRole('button', { name: '探索列表', exact: true }).tap()
  const sidebar = page.getByRole('complementary', { name: '探索景点与美食' })
  await sidebar.getByRole('button', { name: '美食', exact: true }).tap()
  await sidebar.locator('.place-card.food').first().locator('.place-card-open').tap()
  const detail = page.locator('.detail-drawer')
  await detail.getByRole('heading', { name: '寻味概览' }).waitFor()
  await overflow(page)
  await detail.getByRole('button', { name: '对比' }).tap()
  await detail.getByRole('button', { name: '加入行程' }).tap()
  await detail.getByRole('button', { name: '关闭详情' }).tap()
  const tray = page.getByRole('complementary', { name: '已选对比地点' })
  await tray.getByRole('button', { name: '开始对比' }).tap()
  await page.getByRole('dialog').getByText(/已选 1 处/).waitFor()
  await overflow(page)
  await page.getByRole('button', { name: '关闭弹窗' }).tap()
  await tray.getByRole('button', { name: '清空' }).tap()
  await page.getByRole('button', { name: '展开行程' }).tap()
  await page.getByRole('heading', { name: 'Day 1', exact: true }).waitFor()
  await page.waitForFunction(() => {
    const stop = document.querySelector('.route-number')
    return stop && stop.getBoundingClientRect().bottom < document.querySelector('.trip-dock').getBoundingClientRect().top
  })
  await overflow(page)
  await page.getByRole('button', { name: '收起行程' }).tap()
  await page.getByRole('button', { name: '收录宝藏' }).tap()
  await page.getByRole('heading', { name: '收录我的宝藏' }).waitFor()
  await overflow(page)
  await page.getByRole('button', { name: '关闭弹窗' }).tap()
  console.log('✓ 1440×900 desktop and 390×844 touch, double-click, 12× pan bounds, pinch-to-pan, and no horizontal overflow')
  await context.close()
}

async function clusters() {
  const { page, context } = await newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await page.locator('.map-province[aria-label*="澳门"]').press('Enter')
  const zoomOut = page.getByRole('button', { name: '缩小地图' })
  await zoomOut.click()
  await zoomOut.click()
  const low = await mapTransform(page)
  assert(low.k < 4.2)
  await page.locator('.cluster').first().click()
  const menu = page.getByRole('region', { name: '聚合地点' })
  await menu.waitFor()
  assert.deepEqual(await mapTransform(page), low)
  const item = menu.locator('.cluster-item').filter({ hasText: '氹仔旧城区' })
  assert.match(await item.textContent(), /景点.*免费/)
  await item.locator('.artwork img').waitFor()
  await item.getByRole('button', { name: '氹仔旧城区加入行程' }).click()
  assert(await item.getByRole('button', { name: '氹仔旧城区加入行程' }).isDisabled())
  await item.locator('.cluster-place').click()
  const detail = page.locator('.detail-drawer')
  await detail.getByRole('heading', { name: '氹仔旧城区', exact: true }).waitFor()
  await detail.getByRole('button', { name: '关闭详情' }).click()
  await page.getByRole('button', { name: '放大地图' }).click()
  assert((await mapTransform(page)).k >= 4.2)
  await page.locator('.cluster').first().click()
  await menu.waitFor()
  await overflow(page)
  await page.getByRole('button', { name: '山河寻味 · 返回全国' }).click()
  await page.locator('.map-province[aria-label="聚焦广东省"]').press('Enter')
  for (let step = 0; step < 4; step++) await zoomOut.click()
  const wide = await mapTransform(page)
  assert(wide.k < 2.2)
  await page.locator('.cluster').first().click()
  assert((await mapTransform(page)).k > wide.k)
  assert(!(await menu.isVisible()))
  console.log('✓ close-range and high-zoom clusters show photo cards and direct actions, wide clusters fit their members')
  await context.close()
}

