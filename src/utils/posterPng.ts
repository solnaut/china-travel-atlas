const checksumTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte
  for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  return crc
})

function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12)
  const header = new DataView(bytes.buffer)
  header.setUint32(0, data.length)
  bytes.set(new TextEncoder().encode(type), 4)
  bytes.set(data, 8)
  let crc = 0xffffffff
  for (const byte of bytes.subarray(4, -4)) crc = (crc >>> 8) ^ checksumTable[(crc ^ byte) & 0xff]
  header.setUint32(bytes.length - 4, (crc ^ 0xffffffff) >>> 0)
  return bytes
}

export async function encodeTallPoster(
  width: number, height: number, render: (start: number, rows: number) => ImageData,
): Promise<Blob> {
  const header = new Uint8Array(13)
  const dimensions = new DataView(header.buffer)
  dimensions.setUint32(0, width)
  dimensions.setUint32(4, height)
  header.set([8, 2], 8)
  const pieces: BlobPart[] = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', header),
  ]
  let start = 0
  const scanlines = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const rows = Math.min(384, height - start)
      const { data } = render(start, rows)
      const stride = 1 + 3 * width
      const bytes = new Uint8Array(stride * rows)
      for (let row = 0; row < rows; row++) {
        let pixel = row * width * 4
        let write = row * stride + 1
        for (let x = 0; x < width; x++) {
          bytes[write++] = data[pixel++]
          bytes[write++] = data[pixel++]
          bytes[write++] = data[pixel++]
          pixel++
        }
      }
      controller.enqueue(bytes)
      start += rows
      if (start === height) controller.close()
    },
  })
  const reader = scanlines.pipeThrough(new CompressionStream('deflate')).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    pieces.push(chunk('IDAT', value))
  }
  pieces.push(chunk('IEND', new Uint8Array()))
  return new Blob(pieces, { type: 'image/png' })
}
