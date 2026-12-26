// Quick entry: a small box over any app, opened by a shortcut that works everywhere. What you write
// goes to the main chat, and its reply shows in the box; or it starts a chat in a project.
import path from 'node:path'
import { BrowserWindow, globalShortcut, ipcMain, screen, type IpcMainInvokeEvent } from 'electron'
import type { AgentEvent } from '@harness/core'
import type { QuickReply, QuickState } from '../shared/quick'
import { toAccelerator } from '../shared/quick'
import { log } from './logger'

const SIZE = { width: 640, height: 172 }
const MAX_HEIGHT = 560

export interface QuickEntryHost {
  settings(): { enabled: boolean; shortcut: string }
  state(): QuickState
  background(): string
  /** Asks the main chat (`main`), or starts a chat in a project and shows it in the window. Resolves to why it couldn't, or null. */
  send(text: string, to: string): Promise<string | null>
  /** Shows the main chat in the window. */
  open(): void
  /** Whether the shortcut could be registered changed. */
  onRegistered(): void
}

export class QuickEntry {
  private win: BrowserWindow | null = null
  private registered = ''
  /** The shortcut is on, but another app already has it (or this system doesn't allow one). */
  taken = false

  constructor(private readonly host: QuickEntryHost) {
    // Only the box's own page may call these.
    const own = (e: IpcMainInvokeEvent) => !!this.win && !this.win.isDestroyed() && e.sender === this.win.webContents
    ipcMain.handle('quick.state', (e) => (own(e) ? this.host.state() : null))
    ipcMain.handle('quick.hide', (e) => void (own(e) && this.hide()))
    ipcMain.handle('quick.send', async (e, text: unknown, projectId: unknown) => {
      if (!own(e) || typeof text !== 'string' || !text.trim()) return null
      const to = typeof projectId === 'string' && projectId ? projectId : 'main'
      this.asked = to === 'main'
      const why = await this.host.send(text.trim(), to)
      if (!why && to !== 'main') this.hide()
      return why
    })
    ipcMain.handle('quick.open', (e) => {
      if (!own(e)) return
      this.hide()
      this.host.open()
    })
    ipcMain.on('quick.size', (e, height: unknown) => {
      if (!this.win || this.win.isDestroyed() || e.sender !== this.win.webContents || typeof height !== 'number') return
      const [x, y] = this.win.getPosition()
      this.win.setBounds({ x, y, width: SIZE.width, height: Math.round(Math.min(MAX_HEIGHT, Math.max(SIZE.height, height))) })
    })
  }

  /** Something was asked here since the box opened, so the main chat's reply belongs in it. */
  private asked = false

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible()
  }

  /** The main chat's events, while the box shows its reply. */
  hear(e: AgentEvent) {
    if (!this.asked || !this.win || this.win.isDestroyed()) return
    const tell = (r: QuickReply) => this.win!.webContents.send('quick.reply', r)
    if (e.type === 'text') tell({ type: 'text', delta: e.delta })
    else if (e.type === 'tool_start') tell({ type: 'step' })
    else if (e.type === 'asides') {
      const last = e.asides.at(-1)
      if (last?.reply) tell({ type: 'aside', reply: last.reply })
    } else if (e.type === 'error') tell({ type: 'error', message: e.message })
    else if (e.type === 'turn_end') tell({ type: 'end', ok: e.reason === 'done' })
  }

  /** The main chat waits for you: the box says so, and opens it. */
  needs() {
    if (this.asked && this.win && !this.win.isDestroyed()) this.win.webContents.send('quick.reply', { type: 'needs' } satisfies QuickReply)
  }

  /** Follows Settings: registers, changes or drops the shortcut. */
  apply() {
    const { enabled, shortcut } = this.host.settings()
    const want = enabled ? toAccelerator(shortcut) : ''
    if (want === this.registered && !this.taken) return
    if (this.registered) globalShortcut.unregister(this.registered)
    this.registered = ''
    let ok = !want
    try {
      if (want) ok = globalShortcut.register(want, () => this.toggle())
    } catch {
      ok = false // Not a combination this system can listen for.
    }
    if (ok) this.registered = want
    else log.warn('app', 'The quick entry shortcut could not be registered')
    if (this.taken !== !ok) {
      this.taken = !ok
      this.host.onRegistered()
    }
  }

  toggle() {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) return this.hide()
    this.show()
  }

  private show() {
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const at = { x: Math.round(area.x + (area.width - SIZE.width) / 2), y: Math.round(area.y + area.height * 0.22), ...SIZE }
    if (!this.win || this.win.isDestroyed()) this.win = this.create()
    this.asked = false
    this.win.setBounds(at)
    this.win.setBackgroundColor(this.host.background())
    this.win.webContents.send('quick.shown')
    this.win.show()
    this.win.focus()
  }

  hide() {
    if (this.win && !this.win.isDestroyed()) this.win.hide()
  }

  private create(): BrowserWindow {
    const win = new BrowserWindow({
      ...SIZE,
      show: false,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      ...(process.platform === 'darwin' && { type: 'panel' }),
      backgroundColor: this.host.background(),
      webPreferences: { preload: path.join(__dirname, '../preload/quick.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    win.on('blur', () => this.hide())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    const dev = process.env.ELECTRON_RENDERER_URL
    if (dev) void win.loadURL(`${dev}/quick.html`)
    else void win.loadFile(path.join(__dirname, '../renderer/quick.html'))
    return win
  }

  /** The main window closed: a hidden box must not keep the app open. */
  close() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  dispose() {
    if (this.registered) globalShortcut.unregister(this.registered)
    this.close()
  }
}
