// The app's icon in the menu bar (macOS) or tray (Windows, Linux), so the main chat is one click
// away when the window is closed.
import { Menu, nativeImage, Tray, type NativeImage } from 'electron'
import { characterIcon, type CharacterId } from './character-icon'
import { appName, tm } from './i18n'
import { log } from './logger'

export interface TrayHost {
  wanted(): boolean
  character(): CharacterId
  open(): void
  openMain(): void
  /** The quick entry box, or the main chat where it's off. */
  ask(): void
}

export class AppTray {
  private tray: Tray | null = null
  private showing = ''

  constructor(private readonly host: TrayHost) {}

  /** False where the system couldn't show one, so the app must not hide behind it. */
  get shown(): boolean {
    return !!this.tray
  }

  /** The face as it is, never inverted for a dark bar, without the icon's own margin. */
  private image(id: CharacterId): NativeImage {
    const full = characterIcon(id)
    const { width } = full.getSize()
    const edge = Math.round(width * 0.098)
    const face = full.crop({ x: edge, y: edge, width: width - 2 * edge, height: width - 2 * edge })
    const size = process.platform === 'darwin' ? 18 : process.platform === 'win32' ? 16 : 24
    const image = nativeImage.createEmpty()
    for (const scaleFactor of [1, 1.5, 2, 3]) {
      const px = Math.round(size * scaleFactor)
      image.addRepresentation({ scaleFactor, width: px, height: px, buffer: face.resize({ width: px, quality: 'best' }).toPNG() })
    }
    return image
  }

  /** Follows Settings: there or not, whose face, and the menu's language. */
  apply() {
    if (!this.host.wanted()) return this.dispose()
    const id = this.host.character()
    const key = `${id}:${appName()}:${tm('main.tray.ask')}`
    if (this.tray && this.showing === key) return
    try {
      if (!this.tray) {
        this.tray = new Tray(this.image(id))
        // macOS and most Linux desktops open the menu on a click; on Windows a click opens the window.
        if (process.platform === 'win32') this.tray.on('click', () => this.host.open())
      } else this.tray.setImage(this.image(id))
      this.tray.setToolTip(appName())
      this.tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: tm('main.tray.ask'), click: () => this.host.ask() },
          { label: tm('main.tray.openMain'), click: () => this.host.openMain() },
          { label: tm('main.tray.open'), click: () => this.host.open() },
          { type: 'separator' },
          { label: tm('main.menu.quit'), role: 'quit' },
        ]),
      )
      this.showing = key
    } catch (e) {
      log.warn('app', `No tray icon: ${(e as Error).message}`)
      this.dispose()
    }
  }

  dispose() {
    this.tray?.destroy()
    this.tray = null
    this.showing = ''
  }
}
