import crypto from 'node:crypto'
import path from 'node:path'

// The parts of installed-look.ts that only work out names and bytes.

export const APP_ID = 'io.github.parzival-samanyolu.nino'

/**
 * Where a Mac app goes to be called `name`, or null where it isn't the installed copy: on a disk
 * image, in Downloads, or in the read-only place macOS opens a downloaded app from.
 */
export function macRename(bundle: string, name: string, home: string): string | null {
  const folder = path.posix.dirname(bundle)
  if (!bundle.endsWith('.app') || (folder !== '/Applications' && folder !== `${home}/Applications`)) return null
  return `${folder}/${name}.app`
}

/** An .ico of PNG pictures, which Windows reads since Vista. */
export function icoFrom(images: { size: number; png: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let at = head.length
  images.forEach(({ size, png }, i) => {
    const o = 6 + 16 * i
    head[o] = head[o + 1] = size % 256 // 0 stands for 256
    head.writeUInt16LE(1, o + 4)
    head.writeUInt16LE(32, o + 6)
    head.writeUInt32LE(png.length, o + 8)
    head.writeUInt32LE(at, o + 12)
    at += png.length
  })
  return Buffer.concat([head, ...images.map((x) => x.png)])
}

/** The name electron-builder's installer uses for its registry key: a version 5 UUID of the app's id. */
export function installerKey(appId: string): string {
  const space = Buffer.from('50e065bc313411e69bab38c9862bdaf3', 'hex')
  const h = crypto.createHash('sha1').update(space).update(appId).digest().subarray(0, 16)
  h[6] = (h[6]! & 0x0f) | 0x50
  h[8] = (h[8]! & 0x3f) | 0x80
  return h.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

const MARK = 'X-Nino-Character=ali'

/** Whether a launcher in the user's own folder came from here. */
export const ownLauncher = (text: string): boolean => text.split('\n').includes(MARK)

/** The installed launcher with the character's name and picture. It hides itself once the app is gone. */
export function launcherFor(installed: string, name: string, icon: string): string {
  const lines = installed.trimEnd().split('\n')
  const at = lines.indexOf('[Desktop Entry]')
  const end = lines.findIndex((l, i) => i > at && l.startsWith('['))
  const own = lines.slice(at + 1, end < 0 ? undefined : end)
  const exec = own.find((l) => l.startsWith('Exec='))?.slice(5).split(' ')[0] ?? ''
  const kept = own.filter((l) => !/^(Name|Icon|TryExec)(\[|=)/.test(l))
  return ['[Desktop Entry]', `Name=${name}`, `Icon=${icon}`, `TryExec=${exec}`, ...kept.filter((l) => l.trim()), MARK, ...(end < 0 ? [] : ['', ...lines.slice(end)]), ''].join('\n')
}
