/** A picture's width and height from its header (PNG, JPEG, WebP, GIF), or undefined. */
export function pictureSize(b: Uint8Array): { width: number; height: number } | undefined {
  if (b.length < 30) return undefined
  const v = new DataView(b.buffer, b.byteOffset, b.length)
  const tag = (at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))
  const ok = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : undefined)
  if (tag(1, 3) === 'PNG') return ok(v.getUint32(16), v.getUint32(20))
  if (tag(0, 3) === 'GIF') return ok(v.getUint16(6, true), v.getUint16(8, true))
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    if (tag(12) === 'VP8X') return ok(1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8))
    if (tag(12) === 'VP8L') {
      const bits = v.getUint32(21, true)
      return ok(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff))
    }
    return ok(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff)
  }
  if (v.getUint16(0) !== 0xffd8) return undefined
  for (let at = 2; at + 9 < b.length; ) {
    if (b[at] !== 0xff) return undefined
    const marker = b[at + 1]
    // The frame header, whichever kind of JPEG it is.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return ok(v.getUint16(at + 7), v.getUint16(at + 5))
    at += marker === 0xff ? 1 : 2 + v.getUint16(at + 2)
  }
  return undefined
}
