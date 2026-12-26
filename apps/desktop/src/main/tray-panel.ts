// The panel under the menu bar icon (above it on a Windows taskbar): what's going on, and the ways in.
import path from 'node:path'
import { BrowserWindow, ipcMain, screen, type IpcMainInvokeEvent, type Rectangle } from 'electron'
import type { PanelAct, PanelState } from '../shared/panel'
import { PANEL_WIDTH } from '../shared/panel'

/** Room around the card for its shadow, and less at the icon's side: a Mac keeps the whole window under its menu bar. */
const GAP = 14
const NEAR = 6
/** How long the closing takes, as panel.css has it. */
const CLOSE_MS = 130

export interface TrayPanelHost {
  state(): PanelState
  act(a: PanelAct): void
}

export class TrayPanel {
  private win: BrowserWindow | null = null
  private icon: Rectangle | null = null
  private height = 320
  private closing: NodeJS.Timeout | null = null
  private closedAt = 0

  constructor(private readonly host: TrayPanelHost) {
    // Only the panel's own page may call these.
    const own = (e: IpcMainInvokeEvent | Electron.IpcMainEvent) => !!this.win && !this.win.isDestroyed() && e.sender === this.win.webContents
    ipcMain.handle('panel.state', (e) => (own(e) ? this.host.state() : null))
    // The page is there: it may have been opened before it was.
    ipcMain.on('panel.ready', (e) => own(e) && this.visible && this.icon && this.win!.webContents.send('panel.shown', this.above(this.icon)))
    ipcMain.on('panel.hide', (e) => own(e) && this.hide())
    ipcMain.on('panel.act', (e, a: PanelAct) => {
      if (!own(e) || !a || typeof a !== 'object') return
      this.hide()
      this.host.act(a)
    })
    ipcMain.on('panel.size', (e, height: unknown) => {
      if (!own(e) || typeof height !== 'number' || !this.icon) return
      this.height = Math.round(height)
      this.win!.setBounds(this.place(this.icon))
    })
  }

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.closing
  }

  toggle(icon: Rectangle) {
    // The click that takes the focus away has closed it already.
    if (this.visible || Date.now() - this.closedAt < 250) return this.hide()
    if (!this.win || this.win.isDestroyed()) this.win = this.create()
    if (this.closing) clearTimeout(this.closing)
    this.closing = null
    this.icon = icon
    this.win.setBounds(this.place(icon))
    this.win.webContents.send('panel.shown', this.above(icon))
    this.win.show()
    this.win.focus()
  }

  /** Something changed while it's open. */
  changed() {
    if (this.visible) this.win!.webContents.send('panel.changed')
  }

  hide() {
    if (!this.visible) return
    this.closedAt = Date.now()
    this.win!.webContents.send('panel.closing')
    this.closing = setTimeout(() => {
      this.closing = null
      if (this.win && !this.win.isDestroyed()) this.win.hide()
    }, CLOSE_MS)
  }

  /** The icon is in the lower half of the screen, so the panel opens upwards. */
  private above(icon: Rectangle): boolean {
    const { bounds } = screen.getDisplayMatching(icon)
    return icon.y > bounds.y + bounds.height / 2
  }

  private place(icon: Rectangle): Rectangle {
    const { workArea: a } = screen.getDisplayMatching(icon)
    const width = PANEL_WIDTH + 2 * GAP
    const height = Math.min(this.height + GAP + NEAR, a.height)
    const x = Math.round(Math.max(a.x + 6 - GAP, Math.min(icon.x + icon.width / 2 - width / 2, a.x + a.width - width - 6 + GAP)))
    const y = this.above(icon) ? Math.min(icon.y, a.y + a.height) - height : Math.max(icon.y + icon.height, a.y)
    return { x, y: Math.round(y), width, height }
  }

  private create(): BrowserWindow {
    const win = new BrowserWindow({
      width: PANEL_WIDTH + 2 * GAP,
      height: this.height + GAP + NEAR,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      ...(process.platform === 'darwin' && { type: 'panel' }),
      webPreferences: { preload: path.join(__dirname, '../preload/panel.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    })
    if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    win.on('blur', () => this.hide())
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    const dev = process.env.ELECTRON_RENDERER_URL
    if (dev) void win.loadURL(`${dev}/panel.html`)
    else void win.loadFile(path.join(__dirname, '../renderer/panel.html'))
    return win
  }

  /** The main window closed for good: a hidden panel must not keep the app open. */
  close() {
    if (this.closing) clearTimeout(this.closing)
    this.closing = null
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}
