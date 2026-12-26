import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mailSecretId, notesSecretId } from '../mail/presets.js'
import { accountKeyId, accountOrder } from '../providers/accounts.js'
import { parseSettings, type Settings } from '../settings/schema.js'
import type { SecretBackend } from './keychain.js'
import { settingsPath } from './paths.js'

// Bringing in a profile from Xarı, the app Nino grew out of. Everything is copied: the Xarı folder
// and its keychain entries are only ever read, so Xarı goes on working as before.

/** Xarı's data folder and keychain service, under their old names. */
export const XARI_DIR_NAME = 'Xarı Bülbül'
export const XARI_KEYCHAIN_SERVICE = 'xari-bulbul'

/** Imported settings wait here until the next start, so the running app can't write over them. */
const PENDING = 'settings.import.json'

/** What comes along. Left out: logs, caches, browser logins, downloaded models, run times and phone links. */
const PARTS = ['sessions', 'memory', 'bots', 'chats', 'home', 'projects', 'media', 'usage.jsonl', 'automation-runs.json', 'plugins.json', 'skills.json']

export interface XariProfile {
  dir: string
  chats: number
}

export interface ImportReport {
  chats: number
  /** Saved keys that came along, and the names of services whose key must be entered again. */
  keys: number
  missingKeys: string[]
  /** Automations and phone links brought in turned off, so both apps don't run them. */
  turnedOff: number
}

/** Xarı's profile on this computer, or null. NINO_IMPORT_FROM names another folder (tests). */
export function findXariProfile(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): XariProfile | null {
  const base =
    platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming') : env.XDG_CONFIG_HOME || path.join(home, '.config')
  const dir = env.NINO_IMPORT_FROM ? path.resolve(env.NINO_IMPORT_FROM) : path.join(base, XARI_DIR_NAME)
  if (!fs.existsSync(settingsPath(dir))) return null
  return { dir, chats: chatFiles(dir).length }
}

const chatFiles = (dir: string): string[] => {
  try {
    return fs.readdirSync(path.join(dir, 'sessions')).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
}

/** Every profile has a main chat from its first start. Until something is said there, the profile counts as new. */
export function hasOwnChats(dir: string): boolean {
  return chatFiles(dir).some((f) => {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', f), 'utf8')) as { meta?: { main?: boolean }; messages?: unknown[] }
      return !s.meta?.main || !!s.messages?.length
    } catch {
      return true
    }
  })
}

/** Same key as MemoryStore's file for a folder. */
const memoryFile = (folder: string) => `${createHash('sha256').update(folder.normalize('NFC')).digest('hex').slice(0, 16)}.md`

/** `value` with every path inside `from` moved to the same place in `to`, at any depth, object keys included. */
function moved<T>(value: T, from: string, to: string): T {
  const old = from.normalize('NFC')
  const one = (s: string) => {
    const nfc = s.normalize('NFC')
    return nfc === old || nfc.startsWith(old + path.sep) ? to + nfc.slice(old.length) : s
  }
  const walk = (v: unknown): unknown =>
    typeof v === 'string' ? one(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [one(k), walk(x)])) : v
  return walk(value) as T
}

/**
 * Copies a file or a folder with everything in it, keeping file times. Not fs.cpSync: on Windows
 * that ends the whole app when a path has letters outside the system's own set, as "Xarı" does.
 */
function copyTree(from: string, to: string) {
  const stat = fs.lstatSync(from)
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true })
    for (const name of fs.readdirSync(from)) copyTree(path.join(from, name), path.join(to, name))
  } else if (stat.isSymbolicLink()) {
    try {
      fs.symlinkSync(path.resolve(path.dirname(from), fs.readlinkSync(from)), to)
    } catch {
      // Windows makes links only with extra rights; the link's target stays where it is.
    }
  } else if (stat.isFile()) {
    fs.copyFileSync(from, to, fs.constants.COPYFILE_FICLONE)
    fs.utimesSync(to, stat.atime, stat.mtime)
  }
}

/** Copies a Xarı profile into an empty Nino one. Settings take effect at the next start (`applyImport`). */
export function importXariProfile(from: string, to: string, secrets?: { from: SecretBackend; to: SecretBackend }): ImportReport {
  if (hasOwnChats(to)) throw new Error('This profile already has chats.')
  const raw = JSON.parse(fs.readFileSync(settingsPath(from), 'utf8')) as unknown
  const chats = chatFiles(from).length
  fs.mkdirSync(to, { recursive: true })
  for (const part of PARTS) {
    const src = path.join(from, part)
    if (fs.existsSync(src)) copyTree(src, path.join(to, part))
  }

  // Chats in Xarı's own folders now live in Nino's; their folder memory is filed under the new path.
  const folders = new Set<string>()
  for (const f of chatFiles(to)) {
    const file = path.join(to, 'sessions', f)
    try {
      const old = JSON.parse(fs.readFileSync(file, 'utf8')) as { meta?: { cwd?: string }; messages?: unknown }
      const cwd = old.meta?.cwd
      // Paths the app uses move along; what was said stays word for word.
      const next = { ...moved(old, from, to), messages: old.messages }
      if (cwd && next.meta?.cwd !== cwd) folders.add(cwd)
      const { atime, mtime } = fs.statSync(file)
      fs.writeFileSync(file, JSON.stringify(next))
      fs.utimesSync(file, atime, mtime)
    } catch {
      // A damaged chat file stays as it was.
    }
  }
  const settings = moved(parseSettings(raw), from, to)
  for (const p of settings.projects) if (!p.folder) folders.add(path.join(from, 'projects', p.id))
  for (const folder of folders) {
    const mine = path.join(to, 'memory', 'projects', memoryFile(folder))
    if (fs.existsSync(mine)) fs.renameSync(mine, path.join(to, 'memory', 'projects', memoryFile(moved(folder, from, to))))
  }
  for (const f of ['automation-runs.json', 'plugins.json', 'skills.json']) {
    const file = path.join(to, f)
    try {
      fs.writeFileSync(file, JSON.stringify(moved(JSON.parse(fs.readFileSync(file, 'utf8')), from, to), null, 1))
    } catch {
      // Not there, or unreadable: the app starts it fresh.
    }
  }

  // Both apps may be open: only one should answer texts, run automations and start at login.
  const on = settings.schedules.filter((s) => s.enabled).length + (settings.gateways.imessage.enabled ? 1 : 0) + (settings.gateways.whatsapp.enabled ? 1 : 0)
  settings.schedules = settings.schedules.map((s) => ({ ...s, enabled: false }))
  settings.gateways.imessage.enabled = false
  settings.gateways.whatsapp.enabled = false
  settings.app.launchAtLogin = false
  settings.app.onboarded = true
  const keys = copyKeys(settings, secrets)
  fs.writeFileSync(path.join(to, PENDING), JSON.stringify(settings, null, 2))
  return { chats, ...keys, turnedOff: on }
}

/** Provider, tool, mail and notes keys. ChatGPT's sign-in stays behind: two apps sharing one would sign each other out. */
function copyKeys(settings: Settings, secrets?: { from: SecretBackend; to: SecretBackend }): Pick<ImportReport, 'keys' | 'missingKeys'> {
  const wanted: { id: string; name: string; sure: boolean }[] = [
    ...settings.providers.flatMap((p) => accountOrder(p).map((a) => ({ id: accountKeyId(p.id, a.id), name: p.name, sure: false }))),
    ...settings.mcp.servers.map((s) => ({ id: `mcp:${s.id}`, name: s.name || s.id, sure: false })),
    ...settings.mail.accounts.map((a) => ({ id: mailSecretId(a.id), name: a.name || a.address, sure: true })),
    ...settings.notes.sources.map((n) => ({ id: notesSecretId(n.id), name: n.name || n.id, sure: false })),
  ]
  // Without a keychain Xarı's keys are locked to Xarı; name what was in use so it can be entered again.
  const used = new Set([settings.models.default.providerId, ...settings.models.favorites.map((m) => m.providerId)])
  const missing = new Set<string>()
  let keys = 0
  for (const w of wanted) {
    let ok = false
    try {
      const value = secrets && secrets.from.kind !== 'file' ? secrets.from.get(w.id) : undefined
      if (value) {
        secrets!.to.set(w.id, value)
        ok = secrets!.to.get(w.id) === value
      }
    } catch {
      ok = false
    }
    if (ok) keys++
    else if (w.sure || (secrets?.from.kind === 'file' && settings.providers.some((p) => p.id === w.id && p.requiresKey && used.has(p.id)))) missing.add(w.name)
  }
  return { keys, missingKeys: [...missing] }
}

/** At startup, before settings are read: puts imported settings in place. */
export function applyImport(dataDir: string): boolean {
  const pending = path.join(dataDir, PENDING)
  if (!fs.existsSync(pending)) return false
  fs.renameSync(pending, settingsPath(dataDir))
  return true
}
