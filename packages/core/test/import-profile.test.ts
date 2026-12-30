import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { MemoryStore, applyImport, findXariProfile, importXariProfile, hasOwnChats, loadSettingsFile, type SecretBackend } from '../src/index.js'

let root: string, from: string, to: string
const store = (kind: SecretBackend['kind'], data: Record<string, string> = {}): SecretBackend & { data: Record<string, string> } => ({ kind, data, get: (id) => data[id], set: (id, v) => void (data[id] = v), delete: (id) => void delete data[id] })
const chat = (id: string, cwd: string) => fs.writeFileSync(path.join(from, 'sessions', `${id}.json`), JSON.stringify({ meta: { id, title: id, cwd, model: { providerId: 'openrouter', modelId: 'm' }, createdAt: 1, updatedAt: 2 }, messages: [{ role: 'user', content: `see ${from}/x` }], todos: [] }))
const snapshot = (dir: string): Record<string, string> => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const p = path.join(e.parentPath, e.name); return [p, `${fs.statSync(p).mtimeMs}:${fs.readFileSync(p, 'utf8')}`] }))

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-')).normalize('NFC')
  from = path.join(root, 'Xarı Bülbül')
  to = path.join(root, 'Nino')
  fs.mkdirSync(path.join(from, 'sessions'), { recursive: true })
  fs.mkdirSync(path.join(from, 'logs'))
  fs.writeFileSync(path.join(from, 'logs', 'a.log'), 'x')
  fs.writeFileSync(path.join(from, 'secrets.json'), '{}')
  chat('outside', '/code/app')
  chat('inside', path.join(from, 'home'))
  new MemoryStore(path.join(from, 'memory')).add('project', path.join(from, 'home'), 'likes short answers')
  new MemoryStore(path.join(from, 'memory')).add('project', '/code/app', 'uses pnpm')
  const settings = {
    providers: [{ id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' }],
    models: { default: { providerId: 'openrouter', modelId: 'm' } },
    appearance: { theme: 'light' },
    gateways: { whatsapp: { enabled: true, cwd: path.join(from, 'home') } },
    schedules: [{ id: 's1', name: 'Morning', enabled: true, prompt: 'hi', cwd: '/code/app', when: { every: 'day', time: '08:00' } }],
    app: { launchAtLogin: true, openWorkspaces: ['/code/app'] },
  }
  fs.writeFileSync(path.join(from, 'settings.json'), JSON.stringify(settings))
})

describe('bringing in a Xarı profile', () => {
  it('finds it by its old folder name', () => {
    fs.mkdirSync(path.join(root, 'cfg'))
    expect(findXariProfile({ XDG_CONFIG_HOME: path.join(root, 'cfg') }, 'linux', '/nobody')).toBeNull()
    expect(findXariProfile({ XDG_CONFIG_HOME: root }, 'linux', '/nobody')).toEqual({ dir: from, chats: 2 })
    expect(findXariProfile({ APPDATA: root }, 'win32', '/nobody')?.chats).toBe(2)
  })

  it('copies chats, memory and settings, and leaves Xarı exactly as it was', () => {
    const before = snapshot(from)
    const report = importXariProfile(from, to)
    expect(report).toMatchObject({ chats: 2, turnedOff: 2 })
    expect(snapshot(from)).toEqual(before)
    expect(fs.existsSync(path.join(to, 'logs'))).toBe(false)
    expect(fs.existsSync(path.join(to, 'secrets.json'))).toBe(false)
    // Settings wait for the next start.
    expect(fs.existsSync(path.join(to, 'settings.json'))).toBe(false)
    expect(applyImport(to)).toBe(true)
    expect(applyImport(to)).toBe(false)
    const s = loadSettingsFile(to)
    expect(s.appearance.theme).toBe('azerbaijan')
    expect(s.app).toMatchObject({ onboarded: true, launchAtLogin: false, openWorkspaces: ['/code/app'] })
    expect(s.gateways.whatsapp).toMatchObject({ enabled: false, cwd: path.join(to, 'home') })
    expect(s.schedules[0]).toMatchObject({ name: 'Morning', enabled: false })
  })

  it("moves chats in Xarı's own folders to Nino's, with their memory", () => {
    importXariProfile(from, to)
    const read = (id: string) => JSON.parse(fs.readFileSync(path.join(to, 'sessions', `${id}.json`), 'utf8'))
    expect(read('inside').meta.cwd).toBe(path.join(to, 'home'))
    expect(read('outside').meta.cwd).toBe('/code/app')
    // What was said is never rewritten.
    expect(read('inside').messages[0].content).toBe(`see ${from}/x`)
    const memory = new MemoryStore(path.join(to, 'memory'))
    expect(memory.list('project', path.join(to, 'home'))).toEqual(['likes short answers'])
    expect(memory.list('project', '/code/app')).toEqual(['uses pnpm'])
  })

  it('copies folders inside folders, links and file times', () => {
    const deep = path.join(from, 'home', 'göy', 'dağ')
    fs.mkdirSync(deep, { recursive: true })
    fs.writeFileSync(path.join(deep, 'ə.txt'), 'salam')
    fs.utimesSync(path.join(deep, 'ə.txt'), 1000, 1000)
    if (process.platform !== 'win32') fs.symlinkSync('göy', path.join(from, 'home', 'link'))
    importXariProfile(from, to)
    const copy = path.join(to, 'home', 'göy', 'dağ', 'ə.txt')
    expect(fs.readFileSync(copy, 'utf8')).toBe('salam')
    expect(fs.statSync(copy).mtimeMs).toBe(1_000_000)
    if (process.platform !== 'win32') expect(fs.readFileSync(path.join(to, 'home', 'link', 'dağ', 'ə.txt'), 'utf8')).toBe('salam')
  })

  it('brings keys only from a keychain, and names what must be entered again', () => {
    const mine = store('keychain')
    expect(importXariProfile(from, to, { from: store('keychain', { openrouter: 'k1', 'oauth:chatgpt': 'tok' }), to: mine })).toMatchObject({ keys: 1, missingKeys: [] })
    expect(mine.data).toEqual({ openrouter: 'k1' })
    fs.rmSync(to, { recursive: true })
    expect(importXariProfile(from, to, { from: store('file', { openrouter: 'k1' }), to: store('keychain') })).toMatchObject({ keys: 0, missingKeys: ['OpenRouter'] })
  })

  it('never mixes into a profile that has chats', () => {
    importXariProfile(from, to)
    expect(() => importXariProfile(from, to)).toThrow('already has chats')
  })

  it('still counts as new while only the empty main chat is there', () => {
    const main = path.join(to, 'sessions', 'main.json')
    const write = (messages: unknown[]) => (fs.mkdirSync(path.dirname(main), { recursive: true }), fs.writeFileSync(main, JSON.stringify({ meta: { id: 'main', main: true }, messages })))
    write([{ role: 'user', content: 'hi' }])
    expect(hasOwnChats(to)).toBe(true)
    write([])
    expect(hasOwnChats(to)).toBe(false)
    importXariProfile(from, to)
    expect(fs.existsSync(main)).toBe(true)
  })
})
