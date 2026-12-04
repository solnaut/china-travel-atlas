import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const project = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
const launcher = join(project, 'launcher')
const release = join(project, 'release')
const dist = join(project, 'dist')
const title = '山河寻味'
const executable = `${title}.exe`
const fallback = `一键启动-${title}.bat`
const icon = join(launcher, 'app.ico')
const args = process.argv.slice(2)
assert(args.every(arg => arg === '--skip-build'), 'Supported option: --skip-build')
assert.equal(process.platform, 'win32', 'Windows is required to build the portable launcher.')

const windows = process.env.SystemRoot || 'C:\\Windows'
const compiler = ['Framework64', 'Framework'].map(folder =>
  join(windows, 'Microsoft.NET', folder, 'v4.0.30319', 'csc.exe')).find(existsSync)
assert(compiler, 'Windows .NET Framework 4.x C# compiler was not found.')
if (!args.includes('--skip-build')) {
  run(process.execPath, [join(project, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'])
}
assert(existsSync(join(dist, 'index.html')), 'Build dist/index.html before using --skip-build.')

mkdirSync(release, { recursive: true })
assert.equal(realpathSync(release), release, 'release must be inside the project.')
const stage = mkdtempSync(join(release, '.package-'))
const bundle = join(stage, title)
const previous = join(stage, 'previous')
const target = join(release, title)
try {
  mkdirSync(bundle)
  writeFileSync(icon, makeIcon())
  run(compiler, ['/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001', '/utf8output',
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', `/win32icon:${icon}`,
    `/out:${join(bundle, executable)}`, join(launcher, 'Launcher.cs')])

  const app = join(bundle, 'app')
  cpSync(dist, app, { recursive: true })
  copyFileSync(icon, join(app, 'favicon.ico'))
  for (const name of [fallback, 'launcher.ps1']) copyFileSync(join(launcher, name), join(bundle, name))
  writeFileSync(join(bundle, '使用说明.txt'), '\uFEFF' + [
    '山河寻味 · 离线便携版',
    '',
    '打开',
    '先解压整个文件夹，再双击「山河寻味.exe」。地图会在默认浏览器打开。',
    '主程序如被系统拦截，可双击「一键启动-山河寻味.bat」。无需安装 Node.js 或 Python。',
    '',
    '关闭与再次打开',
    '到任务栏右下角（可能在「^」隐藏图标中）右键点击山河寻味，选择打开、复制地址或退出。',
    '通过备用入口启动时，关闭备用入口的窗口即可停止服务。',
    '默认地址为 http://127.0.0.1:18620/。首次使用时若端口被占用，程序会记住实际使用的地址。',
    '以后如果该端口被占用，关闭占用程序后重试，即可继续使用原地址。',
    '',
    '备份个人记录',
    '足迹、笔记、照片、行程和自定义地点保存在当前浏览器个人资料中。',
    '更换浏览器、个人资料或电脑，或清除浏览器数据前，在「我的足迹与备份」中导出个人数据 JSON。',
    '在新环境打开「我的足迹与备份」导入 JSON。默认合并记录，本机笔记、照片和设置优先。',
    '选择「全量覆盖恢复」并确认，可用备份替换本机全部个人记录。分享整个便携文件夹即可分享图鉴。',
    '',
    '手账、行程与分享',
    '收录或编辑宝藏时可在地图点选位置、切换插画或上传照片。详情中可编辑、删除或恢复默认图。',
    '行程支持旺淡季和 1–10 人预算，展开后可查看每日节奏、跨城移动并使用「智能分天」。',
    '在地点卡片可加入对比，最多同屏比较三处。在足迹面板或行程导出菜单可离线保存高清 PNG。',
    '按 / 聚焦搜索，按 Esc 逐层退出当前取点、弹窗、详情或行程面板。',
    '',
  ].join('\r\n'))

  if (existsSync(target)) renameSync(target, previous)
  try {
    renameSync(bundle, target)
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, target)
    throw error
  }
  if (existsSync(previous)) {
    assert.equal(dirname(realpathSync(previous)), stage, 'Previous package must remain in the staging directory.')
    rmSync(previous, { recursive: true })
  }
  console.log(`便携包已生成：${target}`)
} finally {
  // Preserve the previous package if Windows refused to restore it.
  if (!existsSync(previous)) {
    assert.equal(dirname(realpathSync(stage)), release)
    rmSync(stage, { recursive: true })
  }
}

function run(command, arguments_) {
  const result = spawnSync(command, arguments_, { cwd: project, stdio: 'inherit', windowsHide: true, timeout: 180_000 })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${command} exited with ${result.status}`)
}

function makeIcon() {
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const directory = Buffer.alloc(6 + sizes.length * 16)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  let offset = directory.length
  const images = sizes.map((size, index) => {
    const png = renderIcon(size)
    const entry = 6 + index * 16
    directory[entry] = directory[entry + 1] = size % 256
    directory.writeUInt16LE(1, entry + 4)
    directory.writeUInt16LE(32, entry + 6)
    directory.writeUInt32LE(png.length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    offset += png.length
    return png
  })
  return Buffer.concat([directory, ...images])
}

function renderIcon(size) {
  const ridge = [[-.66, .32], [-.32, -.36], [-.15, -.13], [.11, -.55], [.64, .32]]
  const foothill = [[-.66, .32], [-.39, .04], [-.22, .21], [.10, -.14], [.60, .32]]
  const river = [[-.43, .45], [-.19, .40], [.08, .46], [.19, .53], [.06, .62], [-.14, .67]]
  const gold = [234, 199, 125], jade = [130, 197, 162], light = [219, 236, 191]
  const stride = size * 4 + 1
  const pixels = Buffer.alloc(size * stride)
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const color = [0, 0, 0]
      let samples = 0
      for (const dy of [.15, .5, .85]) for (const dx of [.15, .5, .85]) {
        const x = (column + dx) * 2 / size - 1
        const y = (row + dy) * 2 / size - 1
        const r = Math.hypot(x, y)
        if (r > .99) continue
        let pixel = [11 + (1 - r) * 17, 45 + (1 - r) * 39 - y * 9, 43 + (1 - r) * 31 - y * 6]
        if (Math.abs(r - .88) < .024 || Math.abs(r - .96) < .012) pixel = gold
        if ((Math.abs(x) < .029 && Math.abs(y) > .74) || (Math.abs(y) < .029 && Math.abs(x) > .74)) pixel = gold
        if (Math.abs(x + .02) * 1.7 + Math.abs(y + .72) < .088) pixel = gold
        if (inside(x, y, ridge)) pixel = jade
        if (inside(x, y, foothill)) pixel = [61, 132, 108]
        if (nearLine(x, y, ridge, .028)) pixel = light
        if (nearLine(x, y, river, .024)) pixel = gold
        for (let channel = 0; channel < 3; channel++) color[channel] += pixel[channel]
        samples++
      }
      const start = row * stride + 1 + column * 4
      if (samples) {
        for (let channel = 0; channel < 3; channel++) pixels[start + channel] = Math.round(color[channel] / samples)
        pixels[start + 3] = Math.round(255 * samples / 9)
      }
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
}

function inside(x, y, points) {
  let result = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j]
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) result = !result
  }
  return result
}

function nearLine(x, y, points, width) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i]
    const dx = bx - ax, dy = by - ay
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < width) return true
  }
  return false
}

function chunk(name, data) {
  const bytes = Buffer.alloc(12 + data.length)
  bytes.writeUInt32BE(data.length)
  bytes.write(name, 4, 4, 'ascii')
  data.copy(bytes, 8)
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4)
  return bytes
}
