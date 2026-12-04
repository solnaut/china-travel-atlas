import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const repo = 'china-travel-atlas'
const outDirName = '.gh-pages-dist'
const outDir = path.join(root, outDirName)
const rawBase = process.env.VITE_BASE_PATH || '/' + repo + '/'
const base = rawBase.endsWith('/') ? rawBase : rawBase + '/'
if (!/^\/(?:[a-z0-9._-]+\/)*$/i.test(base)) {
  throw new Error('VITE_BASE_PATH must be an absolute URL path ending in /.')
}

function git(args, cwd = root) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 90_000 }).trim()
}

const origin = git(['remote', 'get-url', '--push', 'origin'])
const repository = 'solnaut/' + repo
if (!['https://github.com/', 'git@github.com:', 'ssh://git@github.com/']
  .some(prefix => [prefix + repository, prefix + repository + '.git'].includes(origin))) {
  throw new Error('origin must point to github.com/' + repository)
}

const sha = git(['rev-parse', '--short', 'HEAD'])
const authorName = git(['config', 'user.name'])
const authorEmail = git(['config', 'user.email'])
const redirect = '<!doctype html><html lang="zh-CN"><meta charset="UTF-8">'
  + '<meta http-equiv="refresh" content="0;url=' + base + '">'
  + '<title>返回首页</title><a href="' + base + '">返回首页</a></html>\n'

await mkdir(outDir)
let tempRepo
try {
  const npm = process.env.npm_execpath
  const env = { ...process.env, VITE_BASE_PATH: base, VITE_OUT_DIR: outDirName }
  const options = { cwd: root, env, stdio: 'inherit', timeout: 120_000 }
  if (npm) {
    execFileSync(process.execPath, [npm, 'run', 'build'], options)
  } else if (process.platform === 'win32') {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm.cmd', 'run', 'build'], options)
  } else {
    execFileSync('npm', ['run', 'build'], options)
  }

  for (const entry of await readdir(outDir, { recursive: true })) {
    const segments = entry.split(path.sep)
    if (segments.some(part =>
      /^(?:\.git|\.env(?:\..*)?|node_modules|dist|release|\.gh-pages-dist|\.portable-test-.*|\.desktop-build-.*)$/i.test(part)
      || /\.(?:exe|pem|key|p12|pfx)$/i.test(part))) {
      throw new Error('Forbidden file in Pages output: ' + entry)
    }
  }
  await writeFile(path.join(outDir, '.nojekyll'), '')
  await writeFile(path.join(outDir, '404.html'), redirect)

  tempRepo = await mkdtemp(path.join(tmpdir(), repo + '-pages-'))
  await cp(outDir, tempRepo, { recursive: true })
  git(['init', '-b', 'gh-pages'], tempRepo)
  git(['config', 'user.name', authorName], tempRepo)
  git(['config', 'user.email', authorEmail], tempRepo)
  git(['add', '-A'], tempRepo)
  git(['commit', '-m', 'Deploy GitHub Pages from ' + sha], tempRepo)
  git(['push', '--force', origin, 'gh-pages:gh-pages'], tempRepo)
  console.log('Published GitHub Pages build from ' + sha)
} finally {
  await Promise.all([
    rm(outDir, { recursive: true, force: true }),
    tempRepo && rm(tempRepo, { recursive: true, force: true }),
  ])
}
