// The logo follows the character you choose (Settings › Appearance), where the system lets a running
// app change it: the Dock on macOS while it's open, and its window on Windows and Linux. The icon of
// the installed app itself (Finder, Start menu, a closed app in the Dock) is part of the signed app.
import { app, nativeImage, type BrowserWindow, type NativeImage } from 'electron'
import ali from './icons/ali.png?asset'
import nino from './icons/nino.png?asset'
import { log } from './logger'

export type CharacterId = 'nino' | 'ali'

const images = new Map<CharacterId, NativeImage>()
export function characterIcon(id: CharacterId): NativeImage {
  let image = images.get(id)
  if (!image) {
    image = nativeImage.createFromPath(id === 'ali' ? ali : nino)
    if (image.isEmpty()) log.warn('app', `The ${id} icon could not be read`)
    images.set(id, image)
  }
  return image
}

let inDock: CharacterId = 'nino'

export function showCharacter(id: CharacterId, win: BrowserWindow | null) {
  if (process.platform !== 'darwin') {
    if (win && !win.isDestroyed()) win.setIcon(characterIcon(id))
  } else if (id !== inDock) {
    // Nino's own icon is already there at the start, drawn by macOS from the app.
    app.dock?.setIcon(characterIcon(id))
    inDock = id
    log.info('app', `The Dock shows ${id}`)
  }
}
