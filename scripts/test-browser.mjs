import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { chromium } from 'playwright-core'

const candidates = [
  process.env.ATLAS_CHROMIUM_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
]
const executablePath = candidates.find(path => path && existsSync(path))
assert(existsSync('dist/index.html'), 'Run npm run build before the browser tests.')

const port = await new Promise((resolve, reject) => {
  const socket = createServer().listen(0, '127.0.0.1', () => {
    const { port } = socket.address()
    socket.close(error => error ? reject(error) : resolve(port))
  })
  socket.on('error', reject)
})
const url = 'http://127.0.0.1:' + port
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
  await desktop()
  await mobile()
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
    if (/^https?:/.test(requestUrl) && new URL(requestUrl).origin !== url) {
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
  const transform = () => page.locator('.map-surface g').evaluate(group => {
    const matrix = group.transform.baseVal.consolidate().matrix
    return { x: matrix.e, y: matrix.f, k: matrix.a }
  })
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
  await detail.getByRole('button', { name: '去过' }).click()
  await detail.getByRole('button', { name: '加入行程' }).click()
  await detail.getByRole('textbox', { name: '我的私人笔记' }).fill('带上相机去看清晨西湖。')
  const addedImage = 'public/media/attractions/zj-westlake.jpg'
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

  await page.getByRole('button', { name: /精选路线/ }).click()
  let dialog = page.getByRole('dialog')
  assert.equal(await dialog.locator('.library-card').count(), 13)
  await dialog.getByRole('button', { name: '地图预览' }).first().click()
  await page.locator('.route-preview').waitFor()
  await page.locator('.map-route-line').waitFor()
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
  page.once('dialog', dialog => dialog.accept())
  await dialog.getByLabel('从 JSON 恢复数据').setInputFiles(await backup.path())
  await dialog.getByRole('status').getByText('个人备份已恢复。').waitFor()
  await dialog.getByRole('button', { name: '关闭弹窗' }).click()
  await page.reload({ waitUntil: 'networkidle' })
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

async function mobile() {
  const { page, context } = await newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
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
  await page.getByRole('button', { name: '重置全国' }).tap()
  await page.getByRole('button', { name: '探索列表', exact: true }).tap()
  const sidebar = page.getByRole('complementary', { name: '探索景点与美食' })
  await sidebar.getByRole('button', { name: '美食', exact: true }).tap()
  await sidebar.locator('.place-card.food').first().locator('.place-card-open').tap()
  const detail = page.locator('.detail-drawer')
  await detail.getByRole('heading', { name: '寻味概览' }).waitFor()
  await overflow(page)
  await detail.getByRole('button', { name: '关闭详情' }).tap()
  await page.getByRole('button', { name: '展开行程' }).tap()
  await page.getByRole('heading', { name: 'Day 1', exact: true }).waitFor()
  await overflow(page)
  await page.getByRole('button', { name: '收起行程' }).tap()
  await page.getByRole('button', { name: '收录宝藏' }).tap()
  await page.getByRole('heading', { name: '收录我的宝藏' }).waitFor()
  await overflow(page)
  await page.getByRole('button', { name: '关闭弹窗' }).tap()
  console.log('✓ 1440×900 desktop and 390×844 touch viewport, no horizontal overflow')
  await context.close()
}

