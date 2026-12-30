import { shell, session, type BrowserWindow, type WebFrameMain } from 'electron'
import type { Box, PreviewPick } from '../shared/ipc'
import { pickInPage } from './pick-in-page'

// The page in the live preview: finding the part you click, and a picture of it. The page is the
// user's own project, but nothing it says is trusted: it's cut to size here and told as data later.

/** The name of its frame in the window. */
const FRAME = 'nino-preview'
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
/** How much of the page around a part its picture shows. */
const AROUND = 48

/** Loads the page again, unless its own server already put the change in place. */
const RELOAD = `(() => { if (!document.querySelector('script[src*="@vite/client"],script[src*="/_next/"],script[src*="webpack"]') && !window.webpackHotUpdate && !window.__webpack_hash__) location.reload() })()`

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const box = (v: unknown): Box => {
  const b = (v ?? {}) as Record<string, unknown>
  return { x: num(b.x), y: num(b.y), width: Math.max(0, num(b.width)), height: Math.max(0, num(b.height)) }
}

/** The part of `frame` (where the page is in the window) that a picture of `part` shows. */
export function crop(frame: Box, part: Box): Box | null {
  const left = Math.max(0, part.x - AROUND)
  const top = Math.max(0, part.y - AROUND)
  const right = Math.min(frame.width, part.x + part.width + AROUND)
  const bottom = Math.min(frame.height, part.y + part.height + AROUND)
  return right - left < 4 || bottom - top < 4 ? null : { x: frame.x + left, y: frame.y + top, width: right - left, height: bottom - top }
}

export class PagePicker {
  constructor(private readonly window: () => BrowserWindow | null) {}

  /** The rules for pages in the frame: only this computer's, whatever their servers say about frames. */
  guard(win: BrowserWindow) {
    const keep = (e: { url: string; isMainFrame: boolean; frame: WebFrameMain | null; preventDefault: () => void }) => {
      // Frames inside the page are its own affair.
      if (e.isMainFrame || LOCAL.test(e.url) || (e.frame && e.frame.parent?.parent)) return
      e.preventDefault()
      // A link you clicked goes where links go. The page itself opens nothing.
      if (/^https?:\/\//.test(e.url) && e.frame && win.webContents.focusedFrame === e.frame) void shell.openExternal(e.url)
    }
    win.webContents.on('will-frame-navigate', keep)
    win.webContents.on('will-redirect', keep)
  }

  static allowFrames() {
    session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://localhost:*/*', 'http://127.0.0.1:*/*'] }, (d, done) => {
      if (d.resourceType !== 'subFrame' || !d.responseHeaders) return done({})
      const headers: Record<string, string[]> = {}
      for (const [k, v] of Object.entries(d.responseHeaders)) {
        if (/^x-frame-options$/i.test(k)) continue
        headers[k] = /^content-security-policy$/i.test(k) ? v.map((x) => x.split(';').filter((p) => !/^\s*(frame-ancestors|sandbox)\b/i.test(p)).join(';')) : v
      }
      done({ responseHeaders: headers })
    })
  }

  private get frame(): WebFrameMain | null {
    const wc = this.window()?.webContents
    if (!wc || wc.isDestroyed()) return null
    const frames = wc.mainFrame.frames.filter((f) => LOCAL.test(f.url))
    return frames.find((f) => f.name === FRAME) ?? frames[0] ?? null
  }

  async reload(force = false) {
    const { frame } = this
    if (!frame) return
    await frame.executeJavaScript(force ? 'location.reload()' : RELOAD).catch(() => {})
  }

  private given: ((v: null) => void) | null = null

  stop() {
    void this.frame?.executeJavaScript('window.__ninoPick?.(null)').catch(() => {})
    this.given?.(null)
  }

  async pick(where: Box): Promise<PreviewPick | null> {
    const win = this.window()
    const { frame } = this
    if (!win || !frame) return null
    this.given?.(null)
    // A page that loads again takes its answer with it, so waiting ends then too.
    const gone = new Promise<null>((done) => (this.given = done))
    const leave = (_e: unknown, _url: string, _code: number, _status: string, isMain: boolean) => !isMain && this.given?.(null)
    win.webContents.on('did-frame-navigate', leave)
    let got = null as Record<string, unknown> | null
    try {
      win.webContents.focus()
      got = (await Promise.race([frame.executeJavaScript(`(${pickInPage.toString()})()`), gone]).catch(() => null)) as typeof got
    } finally {
      this.given = null
      win.webContents.off('did-frame-navigate', leave)
    }
    if (!got || typeof got !== 'object') return null
    const pick: PreviewPick = {
      url: text(got.url, 500),
      label: text(got.label, 80),
      selector: text(got.selector, 500),
      html: text(got.html, 2100),
      styles: text(got.styles, 900),
      component: text(got.component, 300),
      source: text(got.source, 300),
      rect: box(got.rect),
      ...(got.point ? { point: { x: num((got.point as Box).x), y: num((got.point as Box).y) } } : {}),
      view: { width: num((got.view as Box)?.width), height: num((got.view as Box)?.height) },
    }
    const shot = crop(box(where), pick.rect)
    const zoom = win.webContents.getZoomFactor()
    const image = shot && (await win.webContents.capturePage({ x: Math.round(shot.x * zoom), y: Math.round(shot.y * zoom), width: Math.round(shot.width * zoom), height: Math.round(shot.height * zoom) }).catch(() => null))
    if (image && !image.isEmpty()) {
      const { width } = image.getSize()
      pick.picture = (width > 1200 ? image.resize({ width: 1200 }) : image).toPNG().toString('base64')
    }
    return pick
  }
}
