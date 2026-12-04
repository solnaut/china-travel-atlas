import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const manifest = JSON.parse(readFileSync(new URL('../../src/data/media-manifest.json', import.meta.url), 'utf8'))
export const sample = manifest['zj-westlake']?.replace(/^\//, '')
assert.match(sample, /^media\/attractions\/[\w-]+\.webp$/)

export function verifyMedia(root) {
  const media = join(root, 'media')
  const files = readdirSync(media, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
  const paths = Object.values(manifest).map(path => {
    assert.match(path, /^\/media\/(?:attractions|foods)\/[\w-]+\.webp$/)
    return path.slice(1)
  }).sort()
  assert(paths.length >= 213, 'At least 213 catalog photos must be available')
  assert.equal(new Set(paths).size, paths.length)
  assert.deepEqual(files.sort(), [...paths, 'media/credits.json'].sort())
  const credits = JSON.parse(readFileSync(join(media, 'credits.json'), 'utf8'))
  assert.deepEqual(Object.keys(credits).sort(), Object.keys(manifest).sort())
  for (const [id, path] of Object.entries(manifest)) assert.equal(credits[id].path, path, id)
  return paths
}
