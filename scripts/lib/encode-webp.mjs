import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { cleanImage, imageExtension } from '../image-bytes.mjs'

const encoder = fileURLToPath(new URL('./encode-webp.py', import.meta.url))

export function encodeWebp(bytes, { keepWebp = true } = {}) {
  const verified = keepWebp && imageExtension(bytes) === 'webp' && cleanImage(bytes)?.equals(bytes)
  const result = spawnSync(process.env.ATLAS_PYTHON || 'python', [encoder, ...(verified ? ['--keep-webp'] : [])], {
    input: bytes, timeout: 20_000, maxBuffer: 8_000_000, windowsHide: true,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(result.stderr.toString().trim() || 'WebP conversion failed')
  const output = result.stdout.length ? result.stdout : bytes
  if (imageExtension(output) !== 'webp' || !cleanImage(output)?.equals(output)) {
    throw new Error('Encoder output failed WebP validation')
  }
  return output
}
