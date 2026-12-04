import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { encodeWebp } from './lib/encode-webp.mjs'

const root = new URL('../', import.meta.url)
const manifestFile = new URL('src/data/media-manifest.json', root)
const creditsFile = new URL('public/media/credits.json', root)
const readJson = async file => JSON.parse(await readFile(file, 'utf8'))
const manifest = await readJson(manifestFile)
const credits = await readJson(creditsFile)
const publicDir = new URL('public/', root)
const entries = Object.entries(manifest)
assert.deepEqual(Object.keys(credits).sort(), Object.keys(manifest).sort())
const disk = []
for (const group of ['attractions', 'foods']) {
  const directory = new URL('media/' + group + '/', publicDir)
  for (const file of await readdir(directory, { withFileTypes: true })) {
    assert(file.isFile(), file.name)
    disk.push('/media/' + group + '/' + file.name)
  }
}
assert.deepEqual(disk.sort(), Object.values(manifest).sort())

const stage = await mkdtemp(fileURLToPath(new URL('.media-webp-', root)))
const publish = []
const obsolete = []
let before = 0
let after = 0
let converted = 0
try {
  for (const [id, path] of entries) {
    const match = path.match(/^\/media\/(attractions|foods)\/([\w-]+)\.(?:jpg|jpeg|png|webp)$/)
    assert(match?.[2] === id && credits[id].path === path, id)
    assert(credits[id].source && credits[id].license, 'Missing attribution for ' + id)
    const source = new URL(path.slice(1), publicDir)
    const original = await readFile(source)
    let output
    try {
      output = encodeWebp(original)
    } catch (error) {
      throw new Error('Could not optimize ' + path, { cause: error })
    }
    const target = '/media/' + match[1] + '/' + id + '.webp'
    before += original.length
    after += output.length
    if (path !== target || !output.equals(original)) {
      const staged = stage + '/' + id + '.webp'
      await writeFile(staged, output)
      publish.push([staged, new URL(target.slice(1), publicDir)])
      converted++
    }
    if (path !== target) obsolete.push(source)
    manifest[id] = credits[id].path = target
    credits[id].changes ??= 'Resized as needed and converted to WebP'
  }

  for (const [destination, data] of [[manifestFile, manifest], [creditsFile, credits]]) {
    const staged = stage + '/' + destination.pathname.split('/').at(-1)
    await writeFile(staged, JSON.stringify(data, null, 2) + '\n')
    publish.push([staged, destination])
  }
  for (const [staged, destination] of publish) await rename(staged, destination)
  for (const source of obsolete) await unlink(source)
} finally {
  for (const name of await readdir(stage)) await unlink(stage + '/' + name)
  await rmdir(stage)
}
console.log(entries.length + ' WebP photos (' + converted + ' converted), ' + (before / 2 ** 20).toFixed(2) +
  ' MiB → ' + (after / 2 ** 20).toFixed(2) + ' MiB')
