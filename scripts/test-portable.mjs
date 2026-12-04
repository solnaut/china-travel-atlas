import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { sample, verifyMedia } from './lib/media-test.mjs'

const project = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
const release = join(project, 'release')
const bundle = join(release, '山河寻味')
const exe = join(bundle, '山河寻味.exe')
const script = join(bundle, 'launcher.ps1')
const windows = process.env.SystemRoot || 'C:\\Windows'
const powershell = join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const pwsh = join(process.env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')
const health = 'shanhe-xunwei-ok'
const children = new Set()
const address = port => `http://127.0.0.1:${port}/`
const browserPath = [process.env.ATLAS_CHROMIUM_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
].find(path => path && existsSync(path))

assert.equal(process.platform, 'win32')
assert(existsSync(bundle), 'Run npm run package before testing the portable bundle.')
assert(browserPath, 'Install Chrome or Edge, or set ATLAS_CHROMIUM_PATH for this build machine.')
assert.equal(realpathSync(release), release)
for (const name of ['山河寻味.exe', '一键启动-山河寻味.bat', 'launcher.ps1', '使用说明.txt', 'app/index.html', 'app/favicon.ico']) {
  assert(statSync(join(bundle, name)).isFile(), name)
}
const executable = readFileSync(exe)
assert(executable.length > 4096, 'EXE is too small')
assert.equal(executable.toString('ascii', 0, 2), 'MZ')
const pe = executable.readUInt32LE(0x3c)
assert.equal(executable.toString('hex', pe, pe + 4), '50450000')
assert.equal(executable.readUInt16LE(pe + 24 + 68), 2, 'EXE must use the Windows GUI subsystem')

const sourceMedia = join(project, 'public')
const packagedMedia = join(bundle, 'app')
const images = verifyMedia(sourceMedia)
assert.deepEqual(verifyMedia(packagedMedia), images)
for (const file of images) assert(readFileSync(join(sourceMedia, file)).equals(readFileSync(join(packagedMedia, file))), file)
console.log(`✓ GUI 可执行文件 ${executable.length} 字节，${images.length} 张图片与源文件逐字节一致`)

const scratch = mkdtempSync(join(release, '.portable-test-'))
const originalTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP }
Object.assign(process.env, { TEMP: scratch, TMP: scratch })
const isolatedEnv = { ...process.env, LOCALAPPDATA: scratch }
let browser
let blocker
try {
  const exePort = await availablePort()
  const gui = start(exe, ['--no-browser', `--port=${exePort}`])
  await verifyHttp(gui, exePort)
  browser = await chromium.launch({ executablePath: browserPath, headless: true, timeout: 15_000 })
  await verifyBrowser(exePort)
  await stop(gui)
  console.log(`✓ EXE HTTP、路径拦截及 Chromium ${browser.version()} 离线渲染`)

  for (const [label, shell] of [['Windows PowerShell 5.1', powershell], ['PowerShell 7', pwsh]]) {
    if (!existsSync(shell) && shell === pwsh) continue
    const port = await availablePort()
    const fallback = startScript(shell, ['-NoBrowser', '-Port', String(port)])
    await verifyHttp(fallback, port)
    await stop(fallback)
    console.log(`✓ ${label} 备用服务的 HTTP、图片和路径拦截`)
  }

  for (const port of Array.from({ length: 16 }, (_, index) => 18620 + index)) {
    assert(!(await isReady(port)), `已有山河寻味在 ${port} 运行。固定端口测试需独占该范围，请退出后再运行。`)
  }
  const primary = start(exe, ['--no-browser'], { ...isolatedEnv, LOCALAPPDATA: join(scratch, 'default-origin') })
  await waitForHealth(primary, 18620)
  await stop(primary)

  blocker = await listen(18620)
  const state = join(scratch, 'ShanheXunwei', 'port.txt')
  const first = start(exe, ['--no-browser'])
  await eventually(() => existsSync(state), first, '未写入固定访问端口')
  const chosen = Number(readFileSync(state, 'ascii'))
  assert(chosen >= 18621 && chosen <= 18635)
  await waitForHealth(first, chosen)
  const duplicateScript = startScript(powershell, ['-NoBrowser'])
  assert.equal((await finished(duplicateScript)).code, 0, duplicateScript.output())
  await waitForHealth(first, chosen)

  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(address(chosen))
    const detail = await openWestLake(page)
    await detail.getByRole('button', { name: '去过', exact: true }).click()
    await detail.getByRole('button', { name: '加入行程' }).click()
    await detail.getByRole('textbox', { name: '我的私人笔记' }).fill('固定地址保留这条笔记。')
    const customName = '测试桂花糯米糍'
    await detail.getByRole('button', { name: '关闭详情' }).click()
    await page.getByRole('button', { name: '收录宝藏' }).click()
    const editor = page.getByRole('dialog')
    await editor.getByRole('button', { name: '美食', exact: true }).click()
    await editor.getByLabel('名称', { exact: true }).fill(customName)
    await editor.getByLabel('省份', { exact: true }).selectOption('浙江省')
    await editor.getByLabel('复用城市坐标').selectOption({ label: '杭州' })
    await editor.getByLabel('分类', { exact: true }).fill('糕点')
    await editor.getByLabel('人均价格（元）', { exact: true }).fill('16')
    await editor.getByLabel('简介', { exact: true }).fill('切换启动器后的保留记录。')
    await editor.getByRole('button', { name: '保存宝藏' }).click()
    await page.locator('.detail-drawer').getByRole('heading', { name: customName, exact: true }).waitFor()
    const storageKey = 'shanhe-atlas-progress'
    await page.waitForFunction(({ key, name }) => localStorage.getItem(key)?.includes(name), { key: storageKey, name: customName })
    const saved = await page.evaluate(key => localStorage.getItem(key), storageKey)
    const progress = JSON.parse(saved)
    assert(progress.visitedAttractionIds.includes('zj-westlake'))
    assert.equal(progress.notesById['zj-westlake'], '固定地址保留这条笔记。')
    assert(progress.savedTrips.some(trip => trip.stops.some(stop => stop.placeId === 'zj-westlake')))
    assert(progress.customPlaces.some(place => place.name === customName))

    await stop(first)
    await closeServer(blocker)
    blocker = null
    const fresh = startScript(powershell, ['-NoBrowser'])
    await waitForHealth(fresh, chosen)
    const duplicateExe = start(exe, ['--no-browser'])
    assert.equal((await finished(duplicateExe)).code, 0, duplicateExe.output())
    await page.reload()
    const restored = await openWestLake(page)
    assert.equal(await restored.getByRole('textbox', { name: '我的私人笔记' }).inputValue(), '固定地址保留这条笔记。')
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKey), saved)
    await restored.getByRole('button', { name: '关闭详情' }).click()
    await page.getByRole('button', { name: '我的足迹与备份' }).click()
    const download = page.waitForEvent('download', { timeout: 8000 })
    await page.getByRole('button', { name: '导出个人数据 JSON' }).click()
    const backup = await download
    assert.match(backup.suggestedFilename(), /\.json$/)
    const exported = readFileSync(await backup.path(), 'utf8')
    assert(exported.includes(customName) && exported.includes('固定地址保留这条笔记。'))
    await stop(fresh)
    assert(!(await isReady(chosen)), '备用服务退出后仍占用测试端口')
  } finally { await context.close() }
  console.log(`✓ 默认使用 18620，占用时记住 ${chosen}，两个入口互相复用，足迹、笔记、行程、宝藏和 JSON 导出均正常`)
} finally {
  try { await browser?.close() } finally {
    try {
      if (blocker) await closeServer(blocker)
      await Promise.all([...children].map(stop))
    } finally {
      for (const [name, value] of Object.entries(originalTemp)) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      assert.equal(dirname(realpathSync(scratch)), release)
      rmSync(scratch, { recursive: true, maxRetries: 4, retryDelay: 100 })
    }
  }
}

async function verifyHttp(child, port) {
  await waitForHealth(child, port)
  const home = await get(port, '/')
  assert.equal(home.status, 200)
  assert.match(home.headers['content-type'], /^text\/html\b/)
  assert.equal(home.headers['cache-control'], 'no-cache')
  assert.equal(home.headers.connection, 'close')
  assert.equal(Number(home.headers['content-length']), home.body.length)
  assert.match(home.body.toString('utf8'), /山河寻味/)
  const image = await get(port, `/${sample}?offline=1`)
  assert.equal(image.status, 200)
  assert.equal(image.headers['content-type'], 'image/webp')
  assert.match(image.headers['cache-control'], /max-age=\d+/)
  assert(image.body.equals(readFileSync(join(project, 'public', sample))))
  const head = await get(port, `/${sample}`, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.headers['content-length'], image.headers['content-length'])
  assert.equal(head.body.length, 0)
  const fallback = await get(port, `/${encodeURIComponent('浙江/行程').replace('%2F', '/')}`)
  assert.equal(fallback.status, 200)
  assert(fallback.body.equals(home.body), 'SPA route must return index.html')
  const instructions = encodeURIComponent('使用说明.txt')
  for (const path of [`/../${instructions}`, `/%2e%2e/${instructions}`, `/..%5c${instructions}`,
    `/%2e%2e%5c${instructions}`, `/C:%5c${instructions}`, '//127.0.0.1/file.txt', `/${sample}::$DATA`]) {
    const response = await get(port, path)
    assert.equal(response.status, 403, path)
    assert(!response.body.includes(Buffer.from('山河寻味')), path)
  }
  for (const path of ['/media/does-not-exist.webp', '/media/does-not-exist.webp/']) {
    assert.equal((await get(port, path)).status, 404, path)
  }
  assert.equal((await get(port, '/', 'POST')).status, 405)
}

async function verifyBrowser(port) {
  const failures = { external: [], console: [], page: [], http: [] }
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } })
  try {
    const base = new URL(address(port)).origin
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== base) {
        failures.external.push(url.href)
        return route.abort()
      }
      return route.continue()
    })
    const page = await context.newPage()
    page.on('console', message => { if (message.type() === 'error') failures.console.push(message.text()) })
    page.on('pageerror', error => failures.page.push(error.message))
    page.on('response', response => { if (response.status() >= 400) failures.http.push(`${response.status()} ${response.url()}`) })
    await page.goto(new URL('浙江/行程', address(port)).href, { waitUntil: 'networkidle' })
    await page.locator('.map-province').first().waitFor()
    assert.equal(await page.locator('.map-province[d]').count(), 34)
    const detail = await openWestLake(page)
    const photo = detail.locator(`img[src="/${sample}"]`).first()
    await photo.waitFor()
    assert(await photo.evaluate(async image => { await image.decode(); return image.naturalWidth > 0 && image.naturalHeight > 0 }))
    assert.equal(await page.getByRole('link', { name: '图片来源' }).getAttribute('href'), '/media/credits.json')
    const credits = await page.request.get(new URL('media/credits.json', address(port)).href)
    assert(credits.ok())
    assert.equal((await credits.json())['zj-westlake'].path, '/' + sample)
    await page.waitForLoadState('networkidle')
    for (const [name, items] of Object.entries(failures)) assert.deepEqual(items, [], `${name} errors or requests`)
    console.log('  地图 34 省，西湖实景图解码成功，控制台错误、页面异常、本地 HTTP 错误和第三方请求均为 0')
  } finally { await context.close() }
}

async function openWestLake(page) {
  await page.locator('[data-province="浙江省"]').press('Enter', { timeout: 8000 })
  const side = page.getByRole('complementary', { name: '探索景点与美食' })
  await side.getByRole('button', { name: '查看杭州西湖详情' }).click({ timeout: 8000 })
  return page.locator('.detail-drawer')
}

function get(port, path, method = 'GET', timeout = 4000) {
  return new Promise((resolve, reject) => {
    // Passing the raw request target preserves traversal strings a URL parser would normalize.
    const request = httpRequest({ hostname: '127.0.0.1', port, path, method, agent: false, signal: AbortSignal.timeout(timeout) }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }))
    })
    request.on('error', reject)
    request.end()
  })
}

async function isReady(port) {
  try {
    const response = await get(port, '/__shanhe_health', 'GET', 350)
    return response.status === 200 && response.body.toString() === health
  } catch { return false }
}

async function waitForHealth(child, port) {
  await eventually(() => isReady(port), child, `健康检查未通过：${address(port)}`)
}

async function eventually(check, child, message) {
  const deadline = Date.now() + 12_000
  while (Date.now() < deadline && !child.result) {
    if (await check()) return
    await delay(100)
  }
  assert.fail(`${message}\n${child.output()}\n${JSON.stringify(child.result)}`)
}

function listen(port) {
  return new Promise((resolve, reject) => {
    const server = createServer((_, response) => response.writeHead(404, { Connection: 'close' }).end())
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

function closeServer(server) {
  return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
}

async function availablePort() {
  const server = await listen(0)
  const { port } = server.address()
  await closeServer(server)
  return port
}

function startScript(shell, args) {
  return start(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args])
}

function start(command, args, env = isolatedEnv) {
  const proc = spawn(command, args, { cwd: bundle, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const child = { proc, result: null, output: () => Buffer.concat(chunks).toString() }
  const chunks = []
  proc.stdout.on('data', chunk => chunks.push(chunk))
  proc.stderr.on('data', chunk => chunks.push(chunk))
  child.done = new Promise(resolve => {
    proc.once('error', error => { child.result = { error: error.message }; resolve(child.result) })
    proc.once('close', (code, signal) => { child.result = { code, signal }; resolve(child.result) })
  })
  children.add(child)
  return child
}

async function finished(child) {
  const timeout = Symbol('timeout')
  const result = await Promise.race([child.done, delay(5000, timeout, { ref: false })])
  assert.notEqual(result, timeout, `PID ${child.proc.pid} did not exit.\n${child.output()}`)
  return result
}

async function stop(child) {
  if (!child.result && child.proc.exitCode === null && child.proc.signalCode === null) child.proc.kill()
  await finished(child)
  children.delete(child)
}
