// The first bytes of a PNG that says it is of a size, for tests: its signature and its header, with nothing drawn.

export function pngOf(width: number, height: number, length = 64): Uint8Array {
  const data = new Uint8Array(length)
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(data.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return data
}
