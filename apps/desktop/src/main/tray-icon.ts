// The menu bar icon's pictures: the character's face in a few moods, made ahead of time by
// docs/brand/tray_frames.mjs, so moving it costs no drawing.
import { nativeImage, type NativeImage } from 'electron'
import type { CharacterId } from './character-icon'
import aliSheet from './icons/tray-ali.png?asset'
import ninoSheet from './icons/tray-nino.png?asset'

/** Where each picture sits in the sheet, as tray_frames.mjs draws them. */
const CELL = 144
const COLUMNS = 6
const STILL = { idle: 0, done: 1, asleep: 2 }
const SWING = Array.from({ length: 12 }, (_, i) => 3 + i)
const BLINK = [15, 16]
/** One round of work: the hair swings out and back, with a blink on the way. */
const WORK = [...SWING.slice(0, 5), ...BLINK, ...SWING.slice(7), ...SWING.slice(1, -1).reverse()]

export type TrayMood = keyof typeof STILL | 'working'
export const framesOf = (mood: TrayMood, moving: boolean): number[] => (mood !== 'working' ? [STILL[mood]] : moving ? WORK : [SWING[0]])

const SIZE = process.platform === 'darwin' ? 18 : process.platform === 'win32' ? 16 : 24
const SCALES = process.platform === 'darwin' ? [1, 2] : [1, 1.5, 2, 3]
const made = new Map<string, NativeImage>()

/** A dot in the lower right corner, in the bar's own ink with a rim of the other. BGRA, premultiplied. */
function addDot(px: Buffer, size: number, dark: boolean) {
  const r = size * 0.17
  const c = size - r * 1.45 - 0.5
  const ink = dark ? 255 : 0
  for (let y = Math.floor(c - r * 1.6); y < size; y++)
    for (let x = Math.floor(c - r * 1.6); x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
      const dot = Math.max(0, Math.min(1, r + 0.5 - d))
      const rim = Math.max(0, Math.min(1, r * 1.45 + 0.5 - d))
      if (!rim || x < 0 || y < 0) continue
      const i = (y * size + x) * 4
      const value = ink * dot + (255 - ink) * (1 - dot)
      for (let k = 0; k < 3; k++) px[i + k] = Math.round(value * rim + px[i + k] * (1 - rim))
      px[i + 3] = Math.round(255 * rim + px[i + 3] * (1 - rim))
    }
}

/** One frame at every size the system may ask for. `dot`: something waits for you. */
export function trayImage(who: CharacterId, frame: number, dot: boolean, dark: boolean): NativeImage {
  const key = `${who}:${frame}:${dot && (dark ? 'd' : 'l')}`
  const known = made.get(key)
  if (known) return known
  const cell = nativeImage.createFromPath(who === 'ali' ? aliSheet : ninoSheet).crop({ x: (frame % COLUMNS) * CELL, y: Math.floor(frame / COLUMNS) * CELL, width: CELL, height: CELL })
  const image = nativeImage.createEmpty()
  for (const scaleFactor of SCALES) {
    const px = Math.round(SIZE * scaleFactor)
    let part = cell.resize({ width: px, height: px, quality: 'best' })
    if (dot) {
      const bitmap = part.toBitmap()
      addDot(bitmap, px, dark)
      part = nativeImage.createFromBitmap(bitmap, { width: px, height: px })
    }
    image.addRepresentation({ scaleFactor, width: px, height: px, buffer: part.toPNG() })
  }
  made.set(key, image)
  return image
}
