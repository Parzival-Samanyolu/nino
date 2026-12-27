// The installed app follows the character you choose too, so the logo and the name stay after you quit.
// Nothing inside the signed app changes, and every step may fail without harm: the app then keeps
// Nino's own icon and name outside its window.
//
// macOS    the app gets a custom icon, as when you paste one in Finder's Get Info, and its file is
//          called Ali.app. The signature covers what is in Contents, so it stays valid. The Dock
//          doesn't look at that icon again, so a plug-in of ours draws it there (native/dock-tile).
// Windows  the Start menu, desktop and taskbar shortcuts change. The name goes through the value the
//          installer keeps in the registry, so an update or uninstall still finds them.
// Linux    a launcher of your own covers the one a package installed. An AppImage installs nothing.
import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, shell, systemPreferences } from 'electron'
import { EDITION } from '../shared/edition'
import { characterIcon, type CharacterId } from './character-icon'
import { APP_ID, icoFrom, installerKey, launcherFor, macRename, ownLauncher } from './installed-look-files'
import { log } from './logger'

const run = promisify(execFile)
export const characterName = (id: CharacterId): string => (id === 'ali' ? 'Ali' : EDITION.name)

/** Where this keeps its own files, and what it changed. */
let dir = ''
const NOTE = () => path.join(dir, 'installed-look.json')
interface Note {
  /** The app has an icon that came from here. */
  icon?: boolean
}
const note = (): Note => {
  try {
    return JSON.parse(fs.readFileSync(NOTE(), 'utf8')) as Note
  } catch {
    return {}
  }
}

/** One change at a time, in the order you chose. */
let last: Promise<void> = Promise.resolve()
let busy = 0
let shown: CharacterId | null = null
let wanted: CharacterId = 'nino'

/** Shows the character on the installed app. Called at each start as well, since an update brings Nino's icon back. */
export function showInstalled(id: CharacterId, dataDir: string) {
  wanted = id
  if (!app.isPackaged || shown === id) return
  shown = id
  dir = path.join(dataDir, 'look')
  const act = process.platform === 'darwin' ? macIcon : process.platform === 'win32' ? windowsShortcuts : linuxLauncher
  busy++
  last = last
    .then(() => act(id))
    .catch((e: unknown) => log.warn('look', `The installed app keeps its icon: ${e instanceof Error ? e.message : String(e)}`))
    .finally(() => busy--)
}

/** Quitting waits for this, so a character you just chose is there. */
export const installedSettled = (): Promise<void> => last

// ---------- macOS

const bundle = () => path.resolve(process.execPath, '../../..')
const SET_ICON = `ObjC.import('AppKit'); function run(a) { const image = a[1] ? $.NSImage.alloc.initWithContentsOfFile(a[1]) : $(); return $.NSWorkspace.sharedWorkspace.setIconForFileOptions(image, a[0], 0) ? 'yes' : 'no' }`

async function macIcon(id: CharacterId) {
  const at = bundle()
  // For the Dock's plug-in, which reads it when it hears about it and each time the Dock starts.
  // Until you choose Ali for the first time, the Dock just shows the app's icon.
  if (id === 'ali' || systemPreferences.getUserDefault('Character', 'string')) {
    systemPreferences.setUserDefault('Character', 'string', id)
    systemPreferences.postNotification(`${APP_ID}.look`, {}, true)
  }
  // Opened from the disk image, or from the read-only copy macOS makes of a downloaded app.
  if (!macRename(at, 'x', os.homedir())) return
  const has = fs.existsSync(path.join(at, 'Icon\r'))
  const ours = !!note().icon
  // An icon you gave the app yourself stays.
  if (id === 'ali' ? has : !has || !ours) return
  fs.mkdirSync(dir, { recursive: true })
  const png = path.join(dir, `${id}.png`)
  if (id === 'ali') fs.writeFileSync(png, characterIcon('ali').toPNG())
  const { stdout } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SET_ICON, at, ...(id === 'ali' ? [png] : [])], { timeout: 20_000 })
  if (stdout.trim() !== 'yes') throw new Error('macOS did not let the app change its icon')
  fs.writeFileSync(NOTE(), JSON.stringify({ icon: id === 'ali' } satisfies Note))
  log.info('look', `The app in Finder shows ${id}`)
}

/** Whether every icon of ours that is kept in the Dock leads to where the app is now. */
const DOCK_FOLLOWS = `ObjC.import('Foundation'); function run(a) {
  const tiles = $.NSUserDefaults.standardUserDefaults.persistentDomainForName('com.apple.dock').objectForKey('persistent-apps')
  for (let i = 0; i < (tiles.isNil() ? 0 : tiles.count); i++) {
    const tile = tiles.objectAtIndex(i).objectForKey('tile-data')
    if (tile.isNil() || ObjC.unwrap(tile.objectForKey('bundle-identifier')) !== a[0] || tile.objectForKey('book').isNil()) continue
    const url = $.NSURL.URLByResolvingBookmarkDataOptionsRelativeToURLBookmarkDataIsStaleError(tile.objectForKey('book'), 768, $(), null, null)
    if (url.isNil() || ObjC.unwrap(url.path) !== a[1]) return 'no'
  }
  return 'yes'
}`

/**
 * The last thing before the app ends: its file takes the character's name, for Finder, the Dock and
 * Spotlight. Only then, because macOS and the updater know a running app by where it was opened.
 * An icon kept in the Dock only knows the path of an app that was just updated, until you open the
 * app from there once. Until then the app keeps its name, or that icon would open nothing.
 */
export function nameInstalled(updating: boolean) {
  if (process.platform !== 'darwin' || !app.isPackaged || updating || busy) return
  const from = bundle()
  const to = macRename(from, characterName(wanted), os.homedir())
  if (!to || to === from) return
  try {
    if (fs.existsSync(to)) return
    fs.renameSync(from, to)
  } catch (e) {
    log.warn('look', `The app keeps its name: ${e instanceof Error ? e.message : String(e)}`)
    return
  }
  let follows = ''
  try {
    follows = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', DOCK_FOLLOWS, APP_ID, to], { encoding: 'utf8', timeout: 10_000 }).trim()
  } catch (e) {
    follows = e instanceof Error ? e.message : String(e)
  }
  if (follows === 'yes') return log.info('look', `The app is called ${path.basename(to)} now`)
  try {
    fs.renameSync(to, from)
    log.info('look', `The app keeps its name, as its icon in the Dock would not find it (${follows.slice(0, 200)})`)
  } catch (e) {
    log.warn('look', `The app is called ${path.basename(to)}, and its icon in the Dock may not find it: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// ---------- Windows

function windowsShortcuts(id: CharacterId) {
  const appData = app.getPath('appData')
  const own = [path.join(appData, 'Microsoft/Windows/Start Menu/Programs'), app.getPath('desktop')]
  const pinned = path.join(appData, 'Microsoft/Internet Explorer/Quick Launch/User Pinned/TaskBar')
  let icon = process.execPath
  if (id === 'ali') {
    fs.mkdirSync(dir, { recursive: true })
    icon = path.join(dir, 'ali.ico')
    const at = (size: number) => characterIcon('ali').resize({ width: size, height: size, quality: 'best' })
    fs.writeFileSync(icon, icoFrom([...[16, 24, 32, 48, 64, 128].map((size) => ({ size, pixels: at(size).toBitmap() })), { size: 256, png: at(256).toPNG() }]))
  }
  const names = [EDITION.name, characterName('ali')]
  const name = characterName(id)
  const mayName = windowsName(name)
  for (const folder of [...own, pinned])
    for (const file of names.map((n) => path.join(folder, `${n}.lnk`))) {
      if (!fs.existsSync(file)) continue
      try {
        const link = shell.readShortcutLink(file)
        if (link.target.toLowerCase() !== process.execPath.toLowerCase()) continue
        if ((link.icon || process.execPath).toLowerCase() !== icon.toLowerCase()) shell.writeShortcutLink(file, 'update', { ...link, icon, iconIndex: 0 })
        const to = path.join(folder, `${name}.lnk`)
        // The taskbar knows its shortcuts by their file, so those keep their name.
        if (folder !== pinned && mayName && file !== to && !fs.existsSync(to)) fs.renameSync(file, to)
      } catch (e) {
        log.warn('look', `A shortcut stays as it is: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  log.info('look', `The shortcuts show ${id}`)
}

/** Tells the installer what the shortcuts are called. Without that it would leave them behind. */
function windowsName(name: string): boolean {
  const key = `HKCU\\Software\\${installerKey(APP_ID)}`
  const reg = (...args: string[]) => execFileSync('reg.exe', args, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 })
  try {
    if (!reg('query', key, '/v', 'InstallLocation').toLowerCase().includes(path.dirname(process.execPath).toLowerCase())) return false
    reg('add', key, '/v', 'ShortcutName', '/t', 'REG_SZ', '/d', name, '/f')
    return true
  } catch {
    return false // installed for everyone, or not by the installer
  }
}

// ---------- Linux

function linuxLauncher(id: CharacterId) {
  const file = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'applications/nino.desktop')
  const mine = fs.existsSync(file) ? ownLauncher(fs.readFileSync(file, 'utf8')) : null
  // A launcher that you wrote yourself stays.
  if (mine === false) return
  const installed = '/usr/share/applications/nino.desktop'
  if (id === 'nino' || process.env.APPIMAGE || !fs.existsSync(installed)) {
    if (mine) fs.rmSync(file)
    return
  }
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const png = path.join(dir, 'ali.png')
  fs.writeFileSync(png, characterIcon('ali').toPNG())
  fs.writeFileSync(file, launcherFor(fs.readFileSync(installed, 'utf8'), characterName('ali'), png))
  log.info('look', 'The launcher shows ali')
}
