export function imageExtension(bytes) {
  if (bytes.length <= 3_072) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9) return 'jpg'
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  return null
}

function technicalExif(segment) {
  if (segment.toString('ascii', 4, 10) !== 'Exif\0\0') return null
  const tiff = segment.subarray(10)
  if (tiff.length < 14) return null
  const little = tiff.toString('ascii', 0, 2) === 'II'
  const u16 = offset => little ? tiff.readUInt16LE(offset) : tiff.readUInt16BE(offset)
  const u32 = offset => little ? tiff.readUInt32LE(offset) : tiff.readUInt32BE(offset)
  const ifd = u32(4)
  if (ifd + 2 > tiff.length) return null
  const count = u16(ifd)
  const tags = new Map()
  for (let i = 0; i < count; i++) {
    const offset = ifd + 2 + i * 12
    if (offset + 12 > tiff.length) return null
    const tag = u16(offset)
    const type = u16(offset + 2)
    if (u32(offset + 4) !== 1) continue
    if ([274, 296].includes(tag) && type === 3) {
      const value = u16(offset + 8)
      if (tag !== 274 || value !== 1) tags.set(tag, [type, value])
    }
    if ([282, 283].includes(tag) && type === 5) {
      const address = u32(offset + 8)
      if (address + 8 <= tiff.length) tags.set(tag, [type, u32(address), u32(address + 4)])
    }
  }
  if (!tags.has(282) && !tags.has(283)) tags.delete(296)
  if (!tags.size) return null

  // Keep only technical orientation and exact physical resolution, excluding every descriptive tag.
  const headerSize = 14 + tags.size * 12
  const result = Buffer.alloc(10 + headerSize + [...tags.values()].filter(([type]) => type === 5).length * 8)
  result.writeUInt16BE(0xffe1)
  result.writeUInt16BE(result.length - 2, 2)
  result.write('Exif\0\0II', 4, 'ascii')
  result.writeUInt16LE(42, 12)
  result.writeUInt32LE(8, 14)
  result.writeUInt16LE(tags.size, 18)
  let offset = 20
  let values = 10 + headerSize
  for (const [tag, [type, value, denominator]] of [...tags].sort(([a], [b]) => a - b)) {
    result.writeUInt16LE(tag, offset)
    result.writeUInt16LE(type, offset + 2)
    result.writeUInt32LE(1, offset + 4)
    if (type === 3) result.writeUInt16LE(value, offset + 8)
    else {
      result.writeUInt32LE(values - 10, offset + 8)
      result.writeUInt32LE(value, values)
      result.writeUInt32LE(denominator, values + 4)
      values += 8
    }
    offset += 12
  }
  return result
}

function stripJpeg(bytes) {
  const parts = [bytes.subarray(0, 2)]
  let offset = 2
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]
    if (marker === 0xda) return Buffer.concat([...parts, bytes.subarray(offset)])
    const next = offset + 2 + bytes.readUInt16BE(offset + 2)
    if (next <= offset + 3 || next > bytes.length) return null
    const segment = bytes.subarray(offset, next)
    if (marker === 0xe1) {
      const technical = technicalExif(segment)
      if (technical) parts.push(technical)
    } else if (marker !== 0xed && marker !== 0xfe) {
      // JFIF density, ICC (APP2), Adobe color transform (APP14), and encoded pixels are retained.
      parts.push(segment)
    }
    offset = next
  }
  return null
}

function stripChunks(bytes, webp) {
  if (webp && bytes.readUInt32LE(4) + 8 !== bytes.length) return null
  const head = Buffer.from(bytes.subarray(0, webp ? 12 : 8))
  const parts = [head]
  let offset = head.length
  const unwanted = webp ? ['EXIF', 'XMP ', 'ICCP'] : ['tEXt', 'iTXt', 'zTXt', 'eXIf']
  let imageData = false
  while (offset + 8 <= bytes.length) {
    const length = webp ? bytes.readUInt32LE(offset + 4) : bytes.readUInt32BE(offset)
    const name = bytes.toString('ascii', offset + (webp ? 0 : 4), offset + (webp ? 4 : 8))
    const next = offset + (webp ? 8 + length + (length % 2) : 12 + length)
    if (next > bytes.length) return null
    if (!unwanted.includes(name)) {
      const chunk = Buffer.from(bytes.subarray(offset, next))
      if (webp && name === 'VP8X') {
        if (length !== 10) return null
        chunk[8] &= ~0x2c
      }
      if (name === 'VP8 ' || name === 'VP8L' || name === 'ANMF') imageData = true
      parts.push(chunk)
    }
    offset = next
  }
  if (offset !== bytes.length || (webp && !imageData)) return null
  const result = Buffer.concat(parts)
  if (webp) result.writeUInt32LE(result.length - 8, 4)
  return result
}

export function cleanImage(bytes) {
  const type = imageExtension(bytes)
  if (type === 'jpg') return stripJpeg(bytes)
  if (type === 'png') return stripChunks(bytes, false)
  if (type === 'webp') return stripChunks(bytes, true)
  return null
}
