import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, powerSaveBlocker, protocol, screen, session, shell, systemPreferences, type WebContents } from 'electron'
import { applyImport, isPlainTheme, LocalApi, MAX_THEME_BYTES, THEME_EXT, ThemeError, LocalApiError, network, Telemetry, defaultScrubContext, scrubLocalApiEnv, telemetryUrl, quietUntil } from '@harness/core'
import { characterIcon, showCharacter } from './character-icon'
import { installedSettled, nameInstalled, showInstalled } from './installed-look'
import { QuickEntry } from './quick-entry'
import { IPC_EVENT, type RendererError, type TrackEvent, type UiEvent } from '../shared/ipc'
import { encodeAppError } from '../shared/app-error'
import { EDITION } from '../shared/edition'
import { AppController, type BackgroundNotice } from './controller'
import { AppError, appName, buildAppMenu, setMainLanguage, tm } from './i18n'
import { AppTray } from './tray'
import { TrayPanel } from './tray-panel'
import type { PanelAct } from '../shared/panel'
import type { Dress, ThemeOffer } from '../shared/themes'
import { errText, log } from './logger'
import { tidySoon } from './tidy'
import { PagePicker } from './page-picker'
import { sampleResources } from './resources'
import { loadShellPath } from './shell-path'
import { ThemeArtist } from './theme-artist'
import { ThemeStore } from './themes'
import { initUpdater, checkForUpdates, installUpdate, updatePending } from './updater'

let win: BrowserWindow | null = null

// Media files (pictures, audio, video the agent or the Media tab made) are shown from this scheme,
// so a video can stream instead of crossing IPC. Main decides which files it serves.
protocol.registerSchemesAsPrivileged([{ scheme: 'nino-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])

/** Twice the size a picture has in the chat, for sharp screens. */
const PREVIEW = { width: 440, height: 320 }

function shrink(data: Buffer) {
  const image = nativeImage.createFromBuffer(data)
  if (image.isEmpty()) return null
  const { width, height } = image.getSize()
  const by = Math.min(PREVIEW.width / width, PREVIEW.height / height)
  if (by >= 1) return null
  const small = image.resize({ width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)), quality: 'good' })
  // PNG keeps see-through parts; photos are far smaller as JPEG.
  return data[0] === 0x89 ? { data: small.toPNG(), mediaType: 'image/png' } : { data: small.toJPEG(82), mediaType: 'image/jpeg' }
}

function serveMedia() {
  protocol.handle('nino-media', (req) => {
    let file = ''
    try {
      const u = new URL(req.url)
      if (u.hostname === 'theme') {
        const [id = '', mode = '', part = ''] = u.pathname.slice(1).split('/').map(decodeURIComponent)
        const got = themes?.picture(id, mode, part, u.searchParams.has('small'))
        // Its address changes with the theme, so the page may keep it.
        return got ? new Response(new Uint8Array(got.bytes), { headers: { 'content-type': got.type, 'x-content-type-options': 'nosniff', 'cache-control': 'max-age=31536000, immutable' } }) : new Response('Not found', { status: 404 })
      }
      if (u.hostname === 'preview') {
        const got = controller?.previews.get(u.pathname.slice(1))
        return got ? new Response(new Uint8Array(got.data), { headers: { 'content-type': got.mediaType, 'x-content-type-options': 'nosniff' } }) : new Response('Not found', { status: 404 })
      }
      file = decodeURIComponent(u.pathname.replace(/^\//, ''))
    } catch {
      /* bad url */
    }
    if (!file || !controller?.mediaFileAllowed(path.normalize(file))) return new Response('Not found', { status: 404 })
    // net.fetch on file: handles Range requests, which the video player needs to seek.
    return net.fetch(pathToFileURL(path.normalize(file)).toString(), { headers: req.headers })
  })
}
let controller: AppController
let themes: ThemeStore | null = null
const artist = new ThemeArtist()
/** Share info. Made once the data folder is known; sends only while the user allows it and after first-run setup. */
let telemetry: Telemetry | null = null
/** The opt-in local settings API (Unix socket / named pipe); null unless started with --local-api or HARNESS_LOCAL_API=1. */
let localApi: LocalApi | null = null

/** Page ids and step names from the renderer: short slugs only. */
const SLUG = /^[a-z0-9_.-]{1,40}$/

function track(e: TrackEvent) {
  if (!telemetry || !e || typeof e !== 'object') return
  if (e.type === 'settings_page' && SLUG.test(e.page)) telemetry.count('feature.settings_page', { page: e.page })
  else if (e.type === 'onboarding' && (e.outcome === 'finished' || e.outcome === 'skipped') && SLUG.test(e.step)) {
    telemetry.event(`onboarding.${e.outcome}`, { step: e.step })
    // A first run's snapshot waits for setup, so it carries the profile and layout just chosen.
    sendSnapshot()
  }
}

let snapshotSent = false
/** Share info's `app.snapshot`, once per app start: system buckets and the shape of the settings. */
function sendSnapshot() {
  if (snapshotSent || !telemetry || !controller) return
  snapshotSent = true
  try {
    let display: { width: number; height: number } | undefined
    try {
      display = screen.getPrimaryDisplay().size
    } catch {
      /* no display yet */
    }
    const system = {
      osVersion: process.getSystemVersion?.() ?? os.release(),
      locale: app.getSystemLocale?.() || app.getLocale(),
      ramBytes: os.totalmem(),
      cpus: os.availableParallelism?.() ?? os.cpus().length,
      screen: display,
    }
    telemetry.event('app.snapshot', controller.telemetrySnapshot(system, app.isPackaged))
  } catch {
    /* never let share info break startup */
  }
}

function reportRendererError(e: RendererError) {
  if (!e || typeof e !== 'object') return
  const frame = String(e.stack ?? '').split('\n').find((l) => /^\s+at /.test(l))?.trim()
  log.error('renderer', `${e.kind === 'crash' ? 'Crash' : e.kind === 'rejection' ? 'Unhandled rejection' : 'Error'}: ${String(e.message ?? '').slice(0, 1000)}`, frame ? { at: frame.slice(0, 300) } : undefined)
  if (!telemetry) return
  const kind = e.kind === 'crash' ? 'crash.renderer' : e.kind === 'rejection' ? 'error.renderer_rejection' : 'error.renderer'
  const err = new Error(String(e.message ?? '').replace(/^\w*Error: /, '').slice(0, 2000))
  // The page's stack starts with the message line, which `error` skips.
  err.stack = String(e.stack ?? '').slice(0, 5000)
  telemetry.error(kind, err)
}

function send(e: UiEvent) {
  tidySoon()
  // State pushes come at every turn start and end, which is when "keep awake while working" changes.
  if (e.type === 'state') keepAwake(e.state.runningSessions.length > 0)
  if (win && !win.isDestroyed()) win.webContents.send(IPC_EVENT, e)
  if (e.type === 'agent' && e.sessionId === controller.mainChatId) quick?.hear(e.event)
  if (e.type === 'permission' && e.sessionId === controller.mainChatId) quick?.needs()
  // Words arriving change nothing there; beginnings, ends and questions do.
  if (e.type !== 'agent' || e.event.type === 'turn_start' || e.event.type === 'turn_end') followInTray()
}

let following: NodeJS.Timeout | null = null
/** The menu bar icon and its panel keep up with what's going on, a few times a second at most. */
function followInTray() {
  following ??= setTimeout(() => {
    following = null
    if (quitting) return
    tray.refresh()
    panel?.changed()
  }, 200)
}

/** The user can see this chat: the window shows it, or the quick entry box shows the main chat's reply. */
function watching(sessionId: string): boolean {
  if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && controller.shownId === sessionId) return true
  return sessionId === controller.mainChatId && !!quick?.visible
}

let blocker: number | null = null
/** Holds off system sleep per `app.keepAwake`: never, while a chat works, or while the app is open. */
function keepAwake(working: boolean) {
  const mode = controller?.getSettings().app.keepAwake ?? 'off'
  const want = mode === 'always' || (mode === 'working' && working)
  if (want && blocker == null) blocker = powerSaveBlocker.start('prevent-app-suspension')
  else if (!want && blocker != null) {
    powerSaveBlocker.stop(blocker)
    blocker = null
  }
}

/** Launch at login exists on macOS and Windows; Linux desktops use autostart files instead. */
const loginItems = process.platform === 'darwin' || process.platform === 'win32'

/** Applies the settings that live outside the controller: login item and sleep blocking. */
function applyDesktopSettings() {
  const s = controller.getSettings().app
  if (loginItems && app.isPackaged && app.getLoginItemSettings().openAtLogin !== s.launchAtLogin) app.setLoginItemSettings({ openAtLogin: s.launchAtLogin })
  keepAwake(controller.state().runningSessions.length > 0)
  if (s.onboarded) quick?.apply()
  showCharacter(controller.getSettings().appearance.character, win)
  showInstalled(controller.getSettings().appearance.character, app.getPath('userData'))
  if (win && !win.isDestroyed()) win.setTitle(appName())
  tray.apply()
}

/** Closing the window leaves the app running, reachable from its icon in the menu bar or tray. */
const keepRunning = () => controller?.getSettings().app.keepRunning ?? process.platform !== 'linux'

const tray = new AppTray({
  wanted: keepRunning,
  character: () => controller.getSettings().appearance.character,
  moves: () => controller.getSettings().appearance.nino.move && controller.getSettings().appearance.motion,
  busy: () => controller.busy(),
  open: () => showWindow(),
  openMain: () => void openMain(),
  ask,
  settings: openSettings,
  panel: (icon) => {
    panel ??= new TrayPanel({ state: () => controller.panelState(windowTheme()), act: fromPanel })
    panel.toggle(icon)
  },
})

/** The panel at the icon, made the first time it opens. */
let panel: TrayPanel | null = null

function ask() {
  if (quick && controller.getSettings().app.quickEntry.enabled) quick.toggle()
  else void openMain()
}

/** Shows the window at a place. A window that is only now being made gets it once its page is there. */
function showAt(e: UiEvent) {
  showWindow()
  if (win!.webContents.isLoading()) win!.webContents.once('did-finish-load', () => setTimeout(() => send(e), 250))
  else send(e)
}

function openSettings() {
  showAt({ type: 'open_settings' })
}

function fromPanel(a: PanelAct) {
  if (a.type === 'chat') {
    showWindow()
    controller.openSession(String(a.id)).then((state) => send({ type: 'state', state, show: true }), () => {})
  } else if (a.type === 'automation') {
    showAt({ type: 'open_automation', id: String(a.id) })
  } else if (a.type === 'ask') ask()
  else if (a.type === 'main') void openMain()
  else if (a.type === 'app') showWindow()
  else if (a.type === 'settings') openSettings()
  else if (a.type === 'quit') app.quit()
}

async function openMain() {
  showWindow()
  await controller.openMain().then((state) => send({ type: 'state', state, show: true }), () => {})
}

/** The box that starts a chat from anywhere (quick-entry.ts). */
let quick: QuickEntry | null = null

function showWindow() {
  if (!win || win.isDestroyed()) createWindow()
  if (win!.isMinimized()) win!.restore()
  win!.show()
  win!.focus()
}

/** Settings handlers return a new state; the desktop-level ones are applied after each. */
async function settingsChanged<T>(p: Promise<T> | T): Promise<T> {
  const r = await p
  applyDesktopSettings()
  // Turning share info off forgets whatever was waiting to be sent.
  if (!controller.getSettings().privacy.shareUsage) telemetry?.drop()
  return r
}

/** Starts the local settings API. The controller validates, saves, updates agents and tells the window; the app state it returns stays inside. */
async function startLocalApi() {
  const api = new LocalApi({
    dataDir: app.getPath('userData'),
    log: (level, message) => log[level]('local-api', message),
    handlers: {
      getLiveSettings: () => controller.getLiveSettings(),
      updateLiveSettings: async (patch) => {
        try {
          await controller.updateLiveSettings(patch)
        } catch (e) {
          if (e instanceof AppError) throw new LocalApiError(400, 'invalid_settings', e.message)
          throw e
        }
      },
    },
  })
  try {
    await api.start()
    localApi = api
  } catch (e) {
    log.error('local-api', `Could not start: ${errText(e)}`)
  }
}

/** Menus, dialogs and notifications follow `appearance.language`: at startup and on every change. */
function languageChanged() {
  const { language, character } = controller.getSettings().appearance
  setMainLanguage(language, character)
  app.setAboutPanelOptions({ applicationName: appName(), applicationVersion: app.getVersion() })
  buildAppMenu(openSettings)
}

/** Tell the user about a chat they aren't looking at; clicking opens it. */
function notify(n: BackgroundNotice) {
  const s = controller?.getSettings().app
  if (!s?.notifications || !s.notify[n.kind] || !Notification.isSupported()) return
  if (quietUntil(s.quietHours, new Date())) {
    held.push(n)
    quietTimer ??= setInterval(showHeld, 30_000)
    return
  }
  showNote(n)
}

/** What came up in quiet hours, shown once they end (looked at twice a minute, so sleep and changed settings don't matter). */
const held: BackgroundNotice[] = []
let quietTimer: NodeJS.Timeout | null = null
function showHeld() {
  const s = controller.getSettings().app
  if (quietUntil(s.quietHours, new Date())) return
  if (quietTimer) clearInterval(quietTimer)
  quietTimer = null
  // One per chat, and none for a question you answered meanwhile.
  const left = [...new Map(held.splice(0).map((n) => [n.sessionId, n])).values()].filter((n) => (n.kind !== 'approval' && n.kind !== 'question') || controller.awaiting(n.sessionId))
  if (left.length === 1) showNote(left[0])
  else if (left.length) showNote({ title: tm('main.quiet.title', { count: left.length }), body: left.map((n) => n.title).join(', ').slice(0, 200) })
}

/** A notification: a click opens its chat, or the Tasks page when it's about several. */
function showNote(n: Pick<BackgroundNotice, 'title' | 'body'> & Partial<BackgroundNotice>) {
  const note = new Notification({ title: n.title, body: n.body, silent: false, ...(process.platform !== 'darwin' && { icon: characterIcon(controller.getSettings().appearance.character) }) })
  note.on('click', () => {
    if (!win || win.isDestroyed()) createWindow()
    win?.show()
    win?.focus()
    // The chat may have been deleted meanwhile.
    if (!n.sessionId) return send({ type: 'open_tasks' })
    controller.openSession(n.sessionId).then((state) => send({ type: 'state', state, show: true }), () => {})
  })
  note.show()
}

/** What a window wears now: black and white under it, and the color theme over that. Passed to the page so its loading screen matches. */
function windowTheme(): { theme: 'dark' | 'light' | 'oled' | 'contrast'; dress: Dress | null } {
  const a = controller?.getSettings().appearance
  const theme = a?.theme ?? 'system'
  const dark = nativeTheme.shouldUseDarkColors
  const dress = themes?.dress(theme, a?.themeMode === 'system' || !a ? dark : a.themeMode === 'dark') ?? null
  return { dress, theme: dress ? dress.base : theme === 'dark' || theme === 'light' || theme === 'oled' || theme === 'contrast' ? theme : dark ? 'dark' : 'light' }
}

/** Shown before the renderer paints: each theme's --bg in sRGB, so the window doesn't flash. */
function windowBackground(): string {
  const { theme, dress } = windowTheme()
  return dress?.vars['--bg'] ?? { oled: '#000000', contrast: '#000000', dark: '#141414', light: '#ffffff' }[theme]
}

/** True when `url` is the app's own page (the dev server, or the bundled index.html). */
function isAppUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) return u.origin === new URL(process.env.ELECTRON_RENDERER_URL).origin
    // A file: URL's origin is "null", so compare paths.
    return u.protocol === 'file:' && path.normalize(fileURLToPath(u)) === path.join(__dirname, '../renderer/index.html')
  } catch {
    return false
  }
}

const isAppPage = (wc: WebContents | null, url?: string) => !!wc && wc === win?.webContents && isAppUrl(url || wc.getURL())

/**
 * Only the app's own page gets permissions. The microphone (for voice input) is the one media
 * device it may use: requests that include the camera or screen are refused.
 */
function setPermissionHandlers() {
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (!isAppPage(wc, details.requestingUrl)) return callback(false)
    if (permission === 'media') {
      const types = (details as { mediaTypes?: string[] }).mediaTypes ?? []
      return callback(types.length > 0 && types.every((t) => t === 'audio'))
    }
    callback(true)
  })
  session.defaultSession.setPermissionCheckHandler((wc, permission, _origin, details) => {
    if (!isAppPage(wc, details.requestingUrl)) return false
    if (permission === 'media') return (details as { mediaType?: string }).mediaType !== 'video'
    return true
  })
}

/** On macOS the system asks once for microphone access; elsewhere the OS doesn't gate it here. */
async function microphoneAccess(): Promise<boolean> {
  if (process.platform !== 'darwin') return true
  const status = systemPreferences.getMediaAccessStatus('microphone')
  if (status === 'granted') return true
  if (status === 'denied' || status === 'restricted') {
    throw new AppError('main.error.micOff')
  }
  return systemPreferences.askForMediaAccess('microphone')
}

/**
 * macOS: the red, yellow and green buttons sit in the middle of the rail's top, which is 84 points
 * wide there (shell.css). From macOS 26 on they stand further apart, 60 points in all instead of 54.
 */
function windowButtons() {
  const major = Number(process.getSystemVersion().split('.')[0])
  return { x: major >= 26 || major === 16 ? 12 : 15, y: 19 }
}

const picker = new PagePicker(() => win)

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 820,
    minHeight: 560,
    show: false,
    title: appName(),
    backgroundColor: windowBackground(),
    ...(process.platform === 'darwin' && { titleBarStyle: 'hidden' as const, trafficLightPosition: windowButtons() }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // A page in the live preview that asks and asks can be told to stop.
      safeDialogs: true,
    },
  })
  picker.guard(win)
  win.once('ready-to-show', () => win?.show())
  win.on('show', () => controller.seen())
  win.once('closed', () => {
    artist.close()
    // A hidden box must not keep the app open, unless the app is to stay.
    if (!keepRunning()) (quick?.close(), panel?.close())
    else if (!quitting && process.platform !== 'darwin' && tray.shown) noteStillRunning()
  })
  // In full screen the window buttons are gone, and so is the room kept for them.
  for (const event of ['enter-full-screen', 'leave-full-screen'] as const) win.on(event as 'enter-full-screen', () => send({ type: 'full_screen', on: event === 'enter-full-screen' }))

  // Links open in the real browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) {
      e.preventDefault()
      if (/^https?:\/\//.test(url)) shell.openExternal(url)
    }
  })

  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return
    log.error('app', `The window's process ended: ${details.reason}`, { exitCode: details.exitCode })
    telemetry?.event('crash.renderer_gone', { reason: details.reason, exitCode: details.exitCode })
  })

  // The theme and the face ride along in the URL so the page paints its loading screen with them before settings arrive.
  const { theme, dress } = windowTheme()
  const face = controller?.getSettings().appearance.character ?? 'nino'
  showCharacter(face, win)
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) win.loadURL(`${process.env.ELECTRON_RENDERER_URL}?theme=${theme}&face=${face}${dress ? `&dress=${encodeURIComponent(JSON.stringify(dress))}` : ''}`)
  else win.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { theme, face, ...(dress && { dress: JSON.stringify(dress) }) } })
}

/**
 * The WhatsApp bridge's source: an extra resource next to app.asar when packaged (electron-builder
 * `extraResources`), the repo folder in development. Only our MIT source ships; its npm
 * dependencies are installed into the data folder when the user turns WhatsApp on.
 */
function whatsappBridgeSource(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'whatsapp-bridge') : path.join(app.getAppPath(), 'resources', 'whatsapp-bridge')
}

/** The app's own themes: beside app.asar when packaged, the repo folder in development. */
function ownThemes(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'themes') : path.join(app.getAppPath(), 'resources', 'themes')
}

/** A theme file opened from outside, shown once the window is there. */
let offered: ThemeOffer | null = null
const themeFileIn = (args: string[]) => args.slice(1).find((a) => !a.startsWith('-') && a.toLowerCase().endsWith(THEME_EXT))

/** Reads a theme file; the message is for whoever opened it. */
function offerTheme(text: string): ThemeOffer {
  try {
    return themes!.offer(text)
  } catch (e) {
    if (!(e instanceof ThemeError)) throw e
    throw new AppError(e.reason === 'newer' ? 'main.error.themeNewer' : e.reason === 'not-a-theme' ? 'main.error.notATheme' : 'main.error.themeBroken')
  }
}

function readThemeFile(file: string): string {
  if (fs.statSync(file).size > MAX_THEME_BYTES) throw new AppError('main.error.themeBroken')
  return fs.readFileSync(file, 'utf8')
}

/** A theme file was opened with the app: the window shows what it is and asks whether to add it. */
function openThemeFile(file: string) {
  try {
    offered = offerTheme(readThemeFile(file))
  } catch (e) {
    log.warn('themes', `A theme file can't be opened: ${errText(e)}`)
    dialog.showErrorBox(appName(), e instanceof AppError ? e.message : tm('main.error.themeBroken'))
    return
  }
  showWindow()
  send({ type: 'theme_offer', offer: offered })
}

/** Opened before the app was ready (macOS sends it that early). */
let openLater: string | null = null
app.on('open-file', (e, file) => {
  if (!file.toLowerCase().endsWith(THEME_EXT)) return
  e.preventDefault()
  if (themes && controller) openThemeFile(file)
  else openLater = file
})

function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, async (_e, ...args) => {
    tidySoon()
    try {
      return await fn(...args)
    } catch (e) {
      // Only the message crosses IPC, so an app error carries its key inside it.
      if (e instanceof AppError) throw new Error(encodeAppError(e.key, e.message))
      throw e
    }
  })
}

function registerIpc() {
  const c = controller
  handle('getState', () => c.state())
  handle('importXari', () => c.importXari())
  handle('restart', () => {
    app.relaunch()
    app.exit(0)
  })
  handle('settings.set', (s) => settingsChanged(c.setSettingsFromWindow(s)))
  handle('settings.reset', () => settingsChanged(c.resetSettings()))
  handle('settings.export', async () => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: 'nino-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return false
    fs.writeFileSync(r.filePath, JSON.stringify(c.exportSettings(), null, 2))
    return true
  })
  handle('settings.import', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    let raw: unknown
    try {
      raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))
    } catch (e) {
      throw new Error(tm('main.error.invalidJson', { detail: (e as Error).message }))
    }
    return settingsChanged(c.importSettings(raw))
  })
  const t = themes!
  handle('themes.now', () => t.now())
  handle('themes.info', (id: unknown) => t.info(String(id)))
  handle('themes.waiting', () => offered)
  handle('themes.keep', async () => {
    const id = t.keepDraft()
    if (!id) return c.state()
    const state = await settingsChanged(c.useTheme(id))
    t.dropDraft()
    return state
  })
  handle('themes.drop', () => t.dropDraft())
  handle('themes.edit', (id: unknown) => {
    const theme = t.get(String(id))
    if (theme) t.setDraft(theme, String(id))
  })
  handle('themes.rename', (id: unknown, name: unknown) => t.rename(String(id), String(name)))
  handle('themes.copy', (id: unknown, name: unknown) => t.copy(String(id), String(name)))
  handle('themes.remove', (id: unknown) => {
    t.remove(String(id))
    // The one that was on is gone: the main theme, and the setting says so.
    const on = c.getSettings().appearance.theme
    return !isPlainTheme(on) && !t.info(on) ? settingsChanged(c.useTheme('azerbaijan')) : c.state()
  })
  handle('themes.export', async (id: unknown, name: unknown) => {
    const out = t.export(String(id), typeof name === 'string' ? name : undefined)
    if (!out) return false
    const r = await dialog.showSaveDialog(win!, { defaultPath: out.name, filters: [{ name: tm('main.dialog.theme'), extensions: [THEME_EXT.slice(1)] }] })
    if (r.canceled || !r.filePath) return false
    fs.writeFileSync(r.filePath, out.text)
    return true
  })
  handle('themes.open', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: tm('main.dialog.theme'), extensions: [THEME_EXT.slice(1)] }] })
    return r.canceled || !r.filePaths[0] ? null : offerTheme(readThemeFile(r.filePaths[0]))
  })
  handle('themes.read', (text: unknown) => offerTheme(String(text)))
  handle('themes.answer', async (ticket: unknown, yes: unknown) => {
    if (offered?.ticket === ticket) offered = null
    if (yes !== true) return void t.decline(String(ticket))
    const id = t.accept(String(ticket))
    return id ? settingsChanged(c.useTheme(id)) : undefined
  })
  handle('keys.set', (id, key) => c.setKey(id, key))
  handle('accounts.add', (providerId, label, key) => c.addAccount(providerId, label, key))
  handle('accounts.setKey', (providerId, accountId, key) => c.setAccountKey(providerId, accountId, key))
  handle('accounts.remove', (providerId, accountId) => c.removeAccount(providerId, accountId))
  handle('providers.test', (id) => c.testProvider(id))
  handle('providers.synapseAccount', () => c.synapseAccount())
  handle('providers.probe', (input) => c.probeEndpoint(input))
  handle('chatgpt.signIn', (consent) => c.signInChatGpt((url) => shell.openExternal(url), !!consent))
  handle('chatgpt.cancel', () => c.cancelChatGptSignIn())
  handle('chatgpt.signOut', () => c.signOutChatGpt())
  handle('chatgpt.dismissWelcome', () => c.dismissChatGptWelcome())
  handle('browser.clearLogins', () => c.clearBrowserLogins())
  handle('models.list', (id, refresh) => c.listModels(id, refresh))
  handle('workspace.pick', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: tm('main.dialog.openProject') })
    if (r.canceled || !r.filePaths[0]) return c.state()
    return c.setWorkspace(r.filePaths[0])
  })
  handle('workspace.set', (p) => c.setWorkspace(p))
  handle('projects.create', (input) => c.createProject(input))
  handle('projects.update', (id, patch) => c.updateProject(id, patch))
  handle('projects.setFolder', (id, dir) => c.setProjectFolder(id, dir))
  handle('projects.remove', (id) => c.removeProject(id))
  handle('projects.reorder', (ids) => c.reorderProjects(ids))
  handle('projects.newChat', (id) => c.newProjectChat(id))
  handle('projects.pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: tm('main.dialog.projectFolder') })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
  handle('projects.pickFiles', async (id) => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], title: tm('main.dialog.projectFiles') })
    return r.canceled ? c.state() : c.addProjectFiles(id, r.filePaths)
  })
  handle('projects.addFiles', (id, files) => c.addProjectFiles(id, files))
  handle('projects.removeFile', (id, name) => c.removeProjectFile(id, name))
  handle('projects.addMemory', (id, fact) => c.addProjectMemory(id, fact))
  handle('projects.removeMemory', (id, fact) => c.removeProjectMemory(id, fact))
  handle('sessions.open', (id) => c.openSession(id))
  handle('sessions.create', (cwd, botId) => c.createSession(cwd ?? undefined, botId ?? undefined))
  handle('sessions.remove', (id) => c.removeSession(id))
  handle('sessions.removeAll', () => c.removeAllSessions())
  // Fire and forget: progress arrives as events; the promise resolves when the turn ends.
  handle('agent.send', (text, attachments) => c.sendMessage(text, attachments))
  handle('files.pick', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], title: tm('main.dialog.attachFiles'), defaultPath: c.state().workspace ?? undefined })
    if (r.canceled) return []
    return r.filePaths.map((p) => ({ name: path.basename(p), path: p, size: fs.statSync(p).size }))
  })
  handle('agent.stop', () => c.stop())
  handle('agent.setModel', (ref) => c.setModel(ref))
  handle('agent.setMode', (mode) => c.setMode(mode))
  handle('agent.setAfk', (on, phrase) => c.setAfk(on === true, typeof phrase === 'string' ? phrase : undefined))
  handle('agent.setMoa', (on) => c.setMoa(on))
  handle('agent.compact', () => c.compact())
  handle('agent.respond', (sessionId, id, answer) => c.respond(sessionId, id, answer))
  handle('agent.answer', (sessionId, id, text) => c.answer(sessionId, id, text))
  handle('agent.retry', () => c.retry())
  handle('agent.revert', (at, file) => c.revert(at, file))
  handle('agent.undo', (at?: number) => c.undo(at))
  handle('preview.open', (on) => c.openPreview(!!on))
  handle('preview.show', (what) => c.againPreview(what))
  handle('preview.check', () => c.checkPreview())
  handle('preview.reload', () => picker.reload(true))
  handle('preview.pick', (where) => picker.pick(where))
  handle('preview.stopPick', () => picker.stop())
  handle('preview.ask', (text, pick) => c.askPreview(String(text), pick))
  handle('works.stop', (id) => c.endWork(String(id)))
  handle('works.read', (id) => c.readWork(String(id)))
  handle('works.undo', (id) => c.undoWork(String(id)))
  handle('agent.editMessage', (index, text, revert) => c.editMessage(index, text, revert))
  handle('plans.connect', (id: string) => c.connectPlan(String(id)))
  handle('plans.signIn', (id: string, method: string) => c.signInPlan(String(id), String(method)))
  handle('plans.cancel', (id: string) => c.cancelPlan(String(id)))
  handle('plans.signOut', (id: string) => c.signOutPlan(String(id)))
  handle('main.open', () => c.openMain())
  handle('main.clear', () => c.clearMain())
  handle('main.earlier', (skip: number) => c.mainEarlier(skip))
  handle('external.signIn', (id: string) => c.signInExternal(id))
  handle('external.setOption', (id: string, value: string) => c.setExternalOption(id, value))
  handle('external.retry', () => c.retryExternal())
  handle('external.find', () => c.findPrograms())
  handle('fs.tree', (dir: string) => c.listDir(dir))
  handle('fs.read', (file: string) => c.readFile(file))
  handle('session.diff', (id: string) => c.sessionDiff(id))
  handle('term.open', (cwd: string, cols: number, rows: number, program?: string) => c.termOpen(cwd, cols, rows, program))
  ipcMain.on('term.write', (e, id: string, data: string) => isAppPage(e.sender) && c.termWrite(id, data))
  ipcMain.on('term.resize', (e, id: string, cols: number, rows: number) => isAppPage(e.sender) && c.termResize(id, cols, rows))
  ipcMain.on('term.kill', (e, id: string) => isAppPage(e.sender) && c.termKill(id))
  handle('usage.exportCsv', async () => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: 'harness-usage.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] })
    if (r.canceled || !r.filePath) return false
    fs.writeFileSync(r.filePath, c.usageCsv())
    return true
  })
  handle('usage.clear', () => c.clearUsage())
  handle('usage.updatePrices', () => c.updatePrices())
  handle('usage.stats', () => c.usageStats())
  handle('mcp.restart', (id) => c.restartMcp(id))
  handle('mcp.setToken', (id, token) => c.setMcpToken(id, token))
  handle('mcp.signIn', (id: string) => c.signInMcp(String(id), (url) => shell.openExternal(url)))
  handle('mcp.cancelSignIn', (id: string) => c.cancelMcpSignIn(String(id)))
  handle('mcp.signOut', (id: string) => c.signOutMcp(String(id)))
  handle('plugins.list', () => c.listPlugins())
  handle('plugins.install', (id: string, scope: 'user' | 'project') => c.installPlugin(id, scope))
  handle('plugins.remove', (id: string) => c.removePlugin(id))
  handle('plugins.setEnabled', (id: string, on: boolean) => c.setPluginEnabled(id, on))
  handle('memory.remove', (scope, fact) => c.removeMemory(scope, fact))
  handle('memory.clear', (scope) => c.clearMemory(scope))
  handle('memory.undo', (sessionId, added, removed) => c.undoMemory(sessionId, added, removed))
  handle('extensions.reload', () => c.reloadExtensions())
  handle('extensions.openDir', async (which) => {
    const dir = c.extensionDir(which)
    if (dir) await shell.openPath(dir)
  })
  handle('skills.remove', (dir: string) => c.removeSkill(dir))
  handle('skills.install', (id: string) => c.installCatalogSkill(id))
  handle('schedules.setBrief', (on: boolean, time?: string) => c.setBrief(on === true, typeof time === 'string' ? time : undefined))
  handle('schedules.save', (s: unknown) => c.saveAutomation(s))
  handle('schedules.remove', (id: string) => c.removeAutomation(String(id)))
  handle('schedules.pause', (on: boolean) => c.pauseAutomations(on === true))
  handle('schedules.runNow', (id: string) => c.runScheduleNow(id))
  handle('automations.markRead', (id: string) => c.automationsMarkRead(id))
  handle('automations.removeRun', (id: string) => c.automationsRemoveRun(id))
  handle('automations.send', (runId: string, draftId: string) => c.draftSend(runId, draftId))
  handle('automations.sendAll', (runId: string) => c.draftSendAll(runId))
  handle('automations.edit', (runId: string, draftId: string, patch: { to?: string; cc?: string; subject?: string; body?: string; disclose?: boolean }) => c.draftEdit(runId, draftId, patch))
  handle('automations.skip', (runId: string, draftId: string) => c.draftSkip(runId, draftId))
  handle('mail.setPassword', (id: string, password: string | null) => c.mailSetPassword(id, password))
  handle('mail.test', (id: string) => c.mailTest(id))
  handle('notes.setToken', (id: string, token: string | null) => c.notesSetToken(id, token))
  handle('notes.test', (id: string) => c.notesTest(id))
  handle('notes.pickVault', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], title: tm('main.dialog.vaultFolder') })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
  handle('schedules.pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: tm('main.dialog.scheduleFolder'), defaultPath: c.state().workspace ?? undefined })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('imessage.test', () => c.imessageTest())
  handle('imessage.check', () => c.imessageCheck())
  handle('imessage.openPrivacy', (pane: 'disk' | 'automation') => {
    if (process.platform !== 'darwin') return
    return shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${pane === 'automation' ? 'Privacy_Automation' : 'Privacy_AllFiles'}`)
  })
  handle('imessage.pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: tm('main.dialog.imessageFolder'), defaultPath: c.state().workspace ?? undefined })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('whatsapp.retry', () => c.whatsappRetry())
  handle('whatsapp.pair', (phone: string) => c.whatsappPair(String(phone ?? '')))
  handle('whatsapp.unlink', () => c.whatsappUnlink())
  handle('whatsapp.test', () => c.whatsappTest())
  handle('whatsapp.newChat', () => c.whatsappNewChat())
  handle('whatsapp.pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: tm('main.dialog.whatsappFolder'), defaultPath: c.state().workspace ?? undefined })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('bots.pickAvatar', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], title: tm('main.dialog.botPicture'), filters: [{ name: tm('main.filter.images'), extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }] })
    return r.canceled || !r.filePaths[0] ? null : c.importBotAvatar(r.filePaths[0])
  })
  handle('bots.pickFolder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: tm('main.dialog.botFolder'), defaultPath: c.state().workspace ?? undefined })
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
  handle('bots.open', (botId: string) => c.openBot(botId))
  handle('bots.newThread', (botId: string) => c.newBotThread(botId))
  handle('bots.imageProvider', () => c.botImageProvider())
  handle('bots.generateAvatar', (input) => c.generateBotAvatar(input))
  handle('bots.saveAvatar', (png) => c.saveBotAvatar(png))
  handle('lobbies.open', (lobbyId: string) => c.openLobby(String(lobbyId ?? '')))
  handle('lobbies.keepTalking', () => c.keepTalking())
  handle('voice.prepare', () => microphoneAccess())
  handle('voice.transcribe', (audio: Uint8Array, mediaType: string) => c.transcribe(audio, mediaType))
  handle('voice.download', () => c.downloadWhisper())
  handle('voice.cancelDownload', () => c.cancelWhisperDownload())
  handle('voice.remove', (what: string) => c.removeWhisper(what))
  handle('tts.synthesize', (text: string, botId?: string | null, preview?: { openai?: string | null; rate?: number | null; style?: string }) => c.synthesizeSpeech(text, botId, preview))
  handle('local.status', () => c.local.status())
  handle('local.installRuntime', () => c.local.installRuntime())
  handle('local.removeRuntime', () => c.local.removeRuntime())
  handle('local.download', (id: string) => c.local.downloadModel(id))
  handle('local.downloadHf', (result) => c.local.downloadHf(result))
  handle('local.cancelDownload', () => c.local.cancel())
  handle('local.remove', (id: string) => c.local.remove(id))
  handle('local.search', (query: string) => c.local.search(query))
  handle('local.addFile', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], title: tm('main.dialog.addModelFile'), filters: [{ name: tm('main.filter.gguf'), extensions: ['gguf'] }] })
    return r.canceled || !r.filePaths[0] ? null : c.local.addFile(r.filePaths[0])
  })
  handle('local.use', (id: string) => c.useLocalModel(id))
  handle('local.stop', () => c.local.stop())
  handle('local.setContext', (id: string, ctx: number | null) => c.setLocalContext(String(id), ctx))
  handle('local.setUnload', (minutes: number | null) => c.setLocalUnload(minutes))
  handle('app.track', (e: TrackEvent) => track(e))
  handle('app.reportError', (e: RendererError) => reportRendererError(e))
  handle('app.openExternal', (url: string) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url)
  })
  handle('app.openPath', async (p: string) => {
    await shell.openPath(p)
  })
  handle('app.showItem', (p: string) => {
    if (typeof p === 'string' && path.isAbsolute(p)) shell.showItemInFolder(p)
  })
  handle('media.options', () => c.media.options())
  handle('media.list', () => ({ items: c.media.list(), jobs: c.media.jobs() }))
  handle('media.create', (req) => c.media.create(req))
  handle('media.cancel', (id: string) => c.media.cancel(String(id)))
  handle('media.front', (id: string) => c.media.front(String(id)))
  handle('media.voices', (id: string) => c.media.voices(String(id)))
  handle('media.sample', (id: string) => c.mediaAccounts.voicePreview(String(id)))
  handle('media.connectElevenLabs', () => c.mediaAccounts.connect((url) => shell.openExternal(url)))
  handle('media.cancelElevenLabs', () => c.mediaAccounts.cancel())
  handle('media.disconnectElevenLabs', () => c.mediaAccounts.disconnect())
  handle('media.download', async (id: string) => {
    const item = c.media.get(String(id))
    if (!item) return false
    const r = await dialog.showSaveDialog(win!, { defaultPath: path.join(app.getPath('downloads'), path.basename(item.file)) })
    if (r.canceled || !r.filePath) return false
    c.media.copyFile(item.id, r.filePath)
    return true
  })
  handle('media.read', async (file: string) => {
    const p = path.normalize(String(file))
    if (!c.mediaFileAllowed(p)) return null
    const size = (await fs.promises.stat(p).catch(() => null))?.size ?? 0
    return size > 0 && size < 40_000_000 ? new Uint8Array(await fs.promises.readFile(p)) : null
  })
  handle('media.remove', (id: string) => c.media.remove(String(id)))
  handle('media.pickImages', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], title: tm('main.dialog.mediaImages'), defaultPath: c.state().workspace ?? undefined, filters: [{ name: tm('main.filter.images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
    return r.canceled ? [] : c.media.allowPicked(r.filePaths.slice(0, 4))
  })
  handle('media.saveToProject', (id: string) => c.mediaSaveToProject(id))
  handle('app.checkForUpdates', () => checkForUpdates())
  handle('app.installUpdate', () => installUpdate())
  handle('logs.read', () => log.read())
  handle('logs.openFolder', async () => {
    if (log.folder) await shell.openPath(log.folder)
  })
  handle('logs.export', async () => {
    const day = new Date().toISOString().slice(0, 10)
    const r = await dialog.showSaveDialog(win!, { defaultPath: `nino-log-${day}.txt`, filters: [{ name: tm('main.filter.text'), extensions: ['txt', 'log'] }] })
    if (r.canceled || !r.filePath) return false
    fs.writeFileSync(r.filePath, log.exportText())
    return true
  })
  handle('monitor.sample', () => sampleResources(c.knownProcesses()))
}

// Electron names its encrypted storage after the app when it starts, so this name must never change.
// userData is set explicitly to <appData>/<dataDirName>, so it doesn't follow the name.
app.setName(EDITION.name)
app.setPath('userData', path.join(app.getPath('appData'), EDITION.dataDirName))
// Windows attributes notifications and taskbar grouping to this id (the installer's appId).
if (process.platform === 'win32') app.setAppUserModelId('io.github.parzival-samanyolu.nino')
// Separate profile for development/testing: HARNESS_DATA_DIR=/tmp/harness pnpm dev. Set before the
// single-instance lock, which is per profile, so a test copy can run next to the installed app.
if (process.env.HARNESS_DATA_DIR) app.setPath('userData', path.resolve(process.env.HARNESS_DATA_DIR))
// Opt-in local API. The request is read once and the variable removed, so no child process (shell
// tool, MCP server, terminal) sees it; the token itself never goes into the environment.
const localApiRequested = process.argv.includes('--local-api') || process.env.HARNESS_LOCAL_API === '1'
scrubLocalApiEnv()
// One copy at a time: a second launch focuses the open window instead.
const gotInstanceLock = app.requestSingleInstanceLock()
if (!gotInstanceLock) app.quit()
app.on('second-instance', (_e, argv) => {
  const file = themeFileIn(argv)
  if (controller && themes && file) openThemeFile(file)
  else if (controller) showWindow()
})

// Uncaught errors in main, for share info. The monitor leaves Electron's own handling as it is.
process.on('uncaughtExceptionMonitor', (err) => {
  log.error('app', `Uncaught exception: ${errText(err)}`, { at: err?.stack?.split('\n')[1]?.trim().slice(0, 300) })
  telemetry?.error('crash.main', err)
})
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason)
  log.error('app', `Unhandled rejection: ${errText(reason)}`, reason instanceof Error ? { at: reason.stack?.split('\n')[1]?.trim().slice(0, 300) } : undefined)
  telemetry?.error('error.main_rejection', reason)
})

// Cap the GPU process's tile and image caches; Chromium sizes them for desktops with lots of
// graphics memory, and on an 8 GB Mac they grew to a few hundred MB over a long session.
app.commandLine.appendSwitch('force-gpu-mem-available-mb', '192')
app.commandLine.appendSwitch('force-gpu-mem-discardable-limit-mb', '32')

app.whenReady().then(async () => {
  app.setName(EDITION.name)
  log.init(app.getPath('userData'))
  log.info('app', `Started ${EDITION.name} ${app.getVersion()}`, { edition: EDITION.id, platform: process.platform, arch: process.arch, os: process.getSystemVersion?.() ?? os.release(), electron: process.versions.electron, packaged: app.isPackaged })
  loadShellPath()
  // Windows/Linux: Electron's default menu binds Ctrl+R, Ctrl+W, Ctrl+Shift+I and others, which the
  // terminal and composer need, so packaged builds drop it; text fields keep their editing keys
  // without a menu. macOS gets the same menu as Electron's default (Cmd+Q, Cmd+H and the Edit menu
  // live there), translated; it's built once the settings are loaded, below.
  if (process.platform !== 'darwin' && app.isPackaged) Menu.setApplicationMenu(null)
  const url = telemetryUrl()
  telemetry = new Telemetry({
    dataDir: app.getPath('userData'),
    appVersion: app.getVersion(),
    url,
    enabled: () => !!controller?.getSettings().privacy.shareUsage,
    // Nothing leaves before first-run setup has shown the switch.
    ready: () => !!controller?.getSettings().app.onboarded,
    scrub: defaultScrubContext(app.getAppPath()),
  })
  if (applyImport(app.getPath('userData'))) log.info('app', 'Settings brought in from Xarı are in place')
  network.online = () => net.isOnline()
  themes = new ThemeStore(ownThemes(), path.join(app.getPath('userData'), 'themes'), () => send({ type: 'themes', now: themes!.now() }), (text) => log.warn('themes', text))
  controller = new AppController(app.getPath('userData'), app.getVersion(), send, notify, { telemetry, themes: { store: themes, artist }, shareInfoOff: !url, shrink, whatsappBridge: whatsappBridgeSource(), onLanguage: languageChanged, onSettingsChanged: () => applyDesktopSettings(), online: () => net.isOnline(), watching, reloadPreview: () => void picker.reload() })
  languageChanged()
  telemetry.event('app.start', { packaged: app.isPackaged })
  telemetry.start()
  registerIpc()
  quick = new QuickEntry({
    settings: () => controller.getSettings().app.quickEntry,
    state: () => controller.quickState(windowTheme()),
    background: windowBackground,
    send: async (text, projectId) => {
      if (projectId === 'main') return controller.askMain(text)
      const why = await controller.quickStart(text, projectId)
      if (!why && controller.shownId !== controller.mainChatId) showWindow()
      return why
    },
    open: () => void openMain(),
    onRegistered: () => {
      controller.quickEntryTaken = !!quick?.taken
      controller.pushState()
    },
  })
  serveMedia()
  setPermissionHandlers()
  PagePicker.allowFrames()
  await controller.restoreWorkspace()
  controller.startMcp()
  controller.startSchedules()
  controller.startGateways()
  // Only the instance holding the profile's lock may own the socket: starting clears a stale one.
  if (localApiRequested && gotInstanceLock) await startLocalApi()
  createWindow()
  const themeFile = openLater ?? themeFileIn(process.argv)
  if (themeFile) openThemeFile(themeFile)
  if (controller.getSettings().app.onboarded) sendSnapshot()
  initUpdater(send, controller.getSettings().app.autoUpdate)
  controller.startPriceUpdates()
  applyDesktopSettings()
  // Session retention: once at launch, then daily while the app stays open.
  controller.pruneSessions()
  setInterval(() => controller.pruneSessions(), 6 * 60 * 60 * 1000).unref()

  app.on('activate', () => {
    if (!win || win.isDestroyed()) createWindow()
  })
})

// Stop MCP server processes before quitting so none are left running.
let disposed = false
let quitting = false

/** Said once, the first time the window is closed and the app stays. */
function noteStillRunning() {
  const s = controller.getSettings()
  if (s.app.closeNoted) return
  void controller.setSettings({ ...s, app: { ...s.app, closeNoted: true } })
  if (Notification.isSupported()) new Notification({ title: appName(), body: tm('main.tray.stillHere'), icon: characterIcon(s.appearance.character) }).show()
}

app.on('before-quit', (e) => {
  quitting = true
  if (disposed || !controller) return
  e.preventDefault()
  disposed = true
  log.info('app', 'Quitting')
  try {
    telemetry?.event('app.session', controller.telemetrySession())
  } catch {
    /* quitting goes on */
  }
  quick?.dispose()
  panel?.close()
  tray.dispose()
  const done = () => app.quit()
  Promise.race([Promise.all([controller.dispose(), telemetry?.flush(), localApi?.stop(), installedSettled()]), new Promise((r) => setTimeout(r, 2000))]).then(done, done)
})

// After everything has closed: the app's file may take the name of the character you chose.
app.on('will-quit', () => nameInstalled(updatePending()))

// Helper processes (GPU, network, utilities) that crash or are killed.
app.on('child-process-gone', (_e, d) => {
  if (d.reason !== 'clean-exit') log.error('app', `${d.name ?? d.type} process ended: ${d.reason}`, { type: d.type, exitCode: d.exitCode })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !(keepRunning() && tray.shown)) app.quit()
})
