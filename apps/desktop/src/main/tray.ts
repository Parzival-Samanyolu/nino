// The app's icon in the menu bar (macOS) or tray (Windows, Linux), so the main chat is one click
// away when the window is closed. A click opens a small panel (tray-panel.ts) where the system says
// where the icon is; elsewhere, and on a right click, it's the system's own menu.
import { Menu, nativeTheme, powerMonitor, systemPreferences, Tray, type Rectangle } from 'electron'
import type { CharacterId } from './character-icon'
import { appName, tm } from './i18n'
import { log } from './logger'
import { framesOf, trayImage, type TrayMood } from './tray-icon'

export interface TrayHost {
  wanted(): boolean
  character(): CharacterId
  /** The face may move (Settings › Appearance). */
  moves(): boolean
  /** What's going on: chats at work, and chats that wait for you. */
  busy(): { working: number; waiting: number }
  open(): void
  openMain(): void
  /** The quick entry box, or the main chat where it's off. */
  ask(): void
  settings(): void
  /** Opens or closes the panel at the icon. */
  panel(icon: Rectangle): void
}

/** Frames a second while she works. Few enough to cost next to nothing. */
const FPS = 8
/** Nobody touched the computer for this long: she falls asleep. */
const AWAY_SECONDS = 5 * 60
const DONE_MS = 4000

export class AppTray {
  private tray: Tray | null = null
  private menu: Menu | null = null
  private menuKey = ''
  private timer: NodeJS.Timeout | null = null
  private awayTimer: NodeJS.Timeout | null = null
  private doneUntil = 0
  private wasWorking = false
  private shows = ''
  /** The system tells clicks and where the icon is; most Linux desktops only open a menu. */
  private placed = false
  private readonly onTheme = () => this.refresh()

  constructor(private readonly host: TrayHost) {}

  /** False where the system couldn't show one, so the app must not hide behind it. */
  get shown(): boolean {
    return !!this.tray
  }

  /** Follows Settings: there or not, whose face, and the menu's language. */
  apply() {
    if (!this.host.wanted()) return this.dispose()
    try {
      if (!this.tray) {
        this.tray = new Tray(trayImage(this.host.character(), 0, false, nativeTheme.shouldUseDarkColors))
        this.placed = process.platform !== 'linux' || this.tray.getBounds().width > 0
        if (this.placed) {
          this.tray.on('click', (_e, bounds) => this.click(bounds))
          this.tray.on('right-click', () => this.menu && this.tray?.popUpContextMenu(this.menu))
        }
        nativeTheme.on('updated', this.onTheme)
        this.awayTimer = setInterval(() => this.refresh(), 30_000)
        this.awayTimer.unref()
      }
      this.tray.setToolTip(appName())
      const key = `${appName()}:${tm('main.tray.ask')}`
      if (key !== this.menuKey) {
        this.menuKey = key
        this.menu = Menu.buildFromTemplate([
          { label: tm('main.tray.ask'), click: () => this.host.ask() },
          { label: tm('main.tray.openMain'), click: () => this.host.openMain() },
          { label: tm('main.tray.open'), click: () => this.host.open() },
          { label: tm('main.menu.settings'), click: () => this.host.settings() },
          { type: 'separator' },
          { label: tm('main.menu.quit'), role: 'quit' },
        ])
        if (!this.placed) this.tray.setContextMenu(this.menu)
      }
      this.refresh()
    } catch (e) {
      log.warn('app', `No tray icon: ${(e as Error).message}`)
      this.dispose()
    }
  }

  private click(from: Rectangle) {
    const icon = from?.width ? from : this.tray?.getBounds()
    if (icon?.width) this.host.panel(icon)
    else if (this.menu) this.tray?.popUpContextMenu(this.menu)
  }

  /** Something began, ended or waits: the face follows. */
  refresh() {
    if (!this.tray) return
    const { working, waiting } = this.host.busy()
    if (this.wasWorking && !working && !waiting) {
      // Pleased for a moment, then herself again.
      this.doneUntil = Date.now() + DONE_MS
      setTimeout(() => this.refresh(), DONE_MS + 50).unref()
    }
    this.wasWorking = working > 0
    const away = powerMonitor.getSystemIdleTime() >= AWAY_SECONDS
    const mood: TrayMood = away ? 'asleep' : working ? 'working' : Date.now() < this.doneUntil ? 'done' : 'idle'
    // Each new picture is a message to the desktop on Linux, so she holds still there.
    const moving = this.host.moves() && this.placed && !systemPreferences.getAnimationSettings().prefersReducedMotion
    this.play(framesOf(mood, moving), waiting > 0)
  }

  private play(frames: number[], dot: boolean) {
    const who = this.host.character()
    const dark = nativeTheme.shouldUseDarkColors
    const key = JSON.stringify([who, frames, dot, dark])
    if (key === this.shows) return
    this.shows = key
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    let i = 0
    const next = () => this.tray?.setImage(trayImage(who, frames[i++ % frames.length], dot, dark))
    next()
    if (frames.length > 1) this.timer = setInterval(next, 1000 / FPS)
  }

  dispose() {
    if (this.timer) clearInterval(this.timer)
    if (this.awayTimer) clearInterval(this.awayTimer)
    nativeTheme.off('updated', this.onTheme)
    this.tray?.destroy()
    this.tray = this.menu = this.timer = this.awayTimer = null
    this.menuKey = this.shows = ''
  }
}
