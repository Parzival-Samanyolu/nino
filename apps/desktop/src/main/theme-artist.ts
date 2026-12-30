import { BrowserWindow, session } from 'electron'
import type { Look } from '@harness/core'
import { drawSvg, flatten, paintPreview } from './theme-drawing'

/** How long the drawing room stays open after its last picture. */
const IDLE_MS = 20_000
const BLANK = `data:text/html,${encodeURIComponent(`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:">`)}`

export interface Raster {
  image: string
  width: number
  height: number
}

/**
 * Turns drawings and photos into the plain pictures a theme is made of. It works in a hidden page of
 * its own that can reach nothing: no network, no files, no part of the app. A drawing is only ever
 * shown there as a picture, where scripts and outside addresses in it do nothing.
 */
export class ThemeArtist {
  private win: BrowserWindow | null = null
  private timer: NodeJS.Timeout | null = null
  private last: Promise<unknown> = Promise.resolve()

  private async page(): Promise<BrowserWindow> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.close(), IDLE_MS)
    this.timer.unref?.()
    if (this.win && !this.win.isDestroyed()) return this.win
    const own = session.fromPartition('theme-artist')
    own.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('data:') }))
    own.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
    const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { session: own, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.win = win
    await win.loadURL(BLANK)
    return win
  }

  close() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  /** One at a time: a photo takes a good part of a second and a lot of memory. */
  private run<A, R>(fn: (a: A) => Promise<R>, arg: A): Promise<R> {
    const next = this.last.then(async () => {
      const win = await this.page()
      const out = await win.webContents.executeJavaScript(`(${fn.toString()})(${JSON.stringify(arg)}).then((v) => ({ v }), (e) => ({ e: String((e && e.message) || e) }))`)
      if (this.timer) this.timer.refresh()
      if (out.e) throw new Error(out.e)
      return out.v as R
    })
    this.last = next.catch(() => {})
    return next
  }

  /** A drawing (SVG) as a picture `width` by `height` pixels. */
  drawing(svg: string, width: number, height: number, type: 'image/png' | 'image/webp' = 'image/png'): Promise<Raster> {
    return this.run(drawSvg, { src: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`, width, height, type })
  }

  /** A photo as a scene of flat colors, the way the app's own scenes are drawn. */
  photo(src: string, o: { colors: number; keep: 'top' | 'middle' | 'bottom'; tint?: string; strength?: number }): Promise<Raster> {
    return this.run(flatten, { src, ...o })
  }

  /** A small drawing of the app in a look, so whoever makes the theme can see it. */
  preview(look: Look): Promise<Raster> {
    return this.run(paintPreview, look)
  }
}
