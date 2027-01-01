import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LENT_TOOLS, readTheme, type Look, type Tool, type ToolContext } from '../src/index.js'
import { ThemeStore } from '../../../apps/desktop/src/main/themes.js'
import { themeTools, type ThemeHost } from '../../../apps/desktop/src/main/theme-tools.js'

const OWN = path.join(import.meta.dirname, '../../../apps/desktop/resources/themes')
const own = (id: string) => fs.readFileSync(path.join(OWN, `${id}.ninotheme`), 'utf8')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

let dir: string
let changed: ReturnType<typeof vi.fn>
let store: ThemeStore
const fresh = () => new ThemeStore(OWN, path.join(dir, 'themes'), changed as () => void)
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nino-themes-'))
  changed = vi.fn()
  store = fresh()
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))
const add = (id: string) => store.accept(store.offer(own(id)).ticket)!

describe('the theme store', () => {
  it('gives the window colors and addresses, never picture data', () => {
    const info = store.info('carpet')!
    expect(info.light!.scene!.image).toMatch(/^nino-media:\/\/theme\/carpet\/light\/scene\?v=\d+$/)
    expect(JSON.stringify(info)).not.toContain('base64')
    expect(store.picture('carpet', 'light', 'scene')!.type).toBe('image/webp')
    expect(store.picture('carpet', 'light', 'border')!.type).toBe('image/png')
    for (const [id, mode, part] of [['carpet', 'dark', 'scene'], ['carpet', 'light', 'colors'], ['carpet', '__proto__', 'scene'], ['../carpet', 'light', 'scene'], ['nope', 'light', 'scene']]) expect(store.picture(id, mode, part)).toBeNull()
  })
  it('has a small picture of every scene of its own, and gives the whole one where there is none', () => {
    for (const file of fs.readdirSync(OWN).filter((f) => f.endsWith('.ninotheme'))) {
      const id = file.slice(0, -'.ninotheme'.length)
      for (const mode of ['light', 'dark'] as const) {
        const whole = store.picture(id, mode, 'scene')
        const small = store.picture(id, mode, 'scene', true)
        if (!whole) expect(small, id).toBeNull()
        else expect(small!.bytes.length, `${id} ${mode}`).toBeLessThan(whole.bytes.length / 4)
      }
    }
    const mine = add('goygol')
    expect(store.picture(mine, 'dark', 'scene', true)).toEqual(store.picture(mine, 'dark', 'scene'))
  })
  it('adds a file only once it is accepted, under a safe name', () => {
    const offer = store.offer(JSON.stringify({ ...JSON.parse(own('sheki')), name: 'Şəki / ../ gecə' }))
    expect(store.mine()).toEqual([])
    expect(store.picture(offer.ticket, 'dark', 'send')).not.toBeNull()
    expect(store.accept(offer.ticket)).toBe('my:seki-gece')
    expect(store.accept(offer.ticket)).toBeNull()
    expect(fs.readdirSync(path.join(dir, 'themes'))).toEqual(['seki-gece.ninotheme'])
    expect(store.mine()[0]).toMatchObject({ id: 'my:seki-gece', name: 'Şəki / ../ gecə' })
  })
  it('keeps two of the same name apart, and names no letters can spell', () => {
    expect([add('paper'), add('paper')]).toEqual(['my:paper', 'my:paper-2'])
    expect(store.accept(store.offer(JSON.stringify({ ...JSON.parse(own('paper')), name: '夜' })).ticket)).toBe('my:theme')
  })
  it('renames, copies, shares and deletes', () => {
    const id = add('goygol')
    store.rename(id, '  The   lake ')
    expect(store.info(id)!.name).toBe('The lake')
    const copy = store.copy(id, 'The lake copy')!
    expect(store.mine().map((t) => t.name)).toEqual(['The lake', 'The lake copy'])
    const out = store.export(copy, 'A/B: "x"?')!
    expect(out.name).toBe('A B x .ninotheme'.replace(' .', '.'))
    expect(readTheme(out.text).theme.credit).toMatch(/GulyaH/)
    store.remove(id)
    expect(store.mine().map((t) => t.id)).toEqual([copy])
    store.rename('paper', 'x')
    store.remove('paper')
    expect(store.info('paper')).not.toBeNull()
  })
  it('a theme that is gone or broken is the main one, and without that black and white', () => {
    const id = add('caspian')
    expect(store.dress(id, false)).toMatchObject({ id, base: 'dark' })
    const file = path.join(dir, 'themes', 'caspian.ninotheme')
    const { atime, mtime } = fs.statSync(file)
    fs.writeFileSync(file, '{')
    // As when both writes fall in one tick of the clock.
    fs.utimesSync(file, atime, mtime)
    expect(store.dress(id, true)).toMatchObject({ id: 'azerbaijan', base: 'dark' })
    expect(store.dress(id, false)).toMatchObject({ id: 'azerbaijan', base: 'light' })
    expect(store.dress('oled', true)).toBeNull()
    expect(new ThemeStore(path.join(dir, 'none'), path.join(dir, 'themes')).dress('azerbaijan', true)).toBeNull()
  })
  it('a theme in the making outlives a restart', () => {
    const id = add('paper')
    store.setDraft({ ...readTheme(own('paper')).theme, name: 'Mine' }, id)
    const again = fresh()
    expect(again.draft()).toMatchObject({ id: 'draft', name: 'Mine', edits: id })
    expect(again.mine().map((t) => t.id)).toEqual([id])
    expect(again.keepDraft()).toBe(id)
    again.dropDraft()
    expect(fresh().draft()).toBeNull()
    expect(again.info(id)!.name).toBe('Mine')
  })
})

describe('the theme tools', () => {
  const colors = { background: '#0a1420', rail: '#071019', panel: '#11202f', raised: '#1a2f42', line: '#22394e', outline: '#6e8ba3', text: '#edf5fa', quiet: '#9db5c6', accent: '#3fc3b8', onAccent: '#04211e', danger: '#ff8f86', added: '#86d58a' }
  const svg = (box = '0 0 32 48') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><rect width="9" height="9"/></svg>`
  let allowed = true
  let used: string[]
  let drawn: { svg: string; w: number; h: number }[]
  let sent: { mediaType: string; data: string } | null
  let tools: Record<string, Tool>
  const ctx = (more: object = {}) => ({ cwd: dir, signal: new AbortController().signal, runSubagent: async () => ({ content: '' }), media: { vision: true }, ...more }) as unknown as ToolContext
  const run = (name: string, input: unknown, c = ctx()) => tools[name].execute(tools[name].parse(input), c)
  beforeEach(() => {
    allowed = true
    used = []
    drawn = []
    sent = null
    const picture = { image: PNG, width: 1, height: 1 }
    const host: ThemeHost = {
      allowed: () => allowed,
      store,
      current: () => 'azerbaijan',
      use: async (id) => void used.push(id),
      attached: () => sent,
      artist: { drawing: async (svg, w, h) => (drawn.push({ svg, w, h }), picture), photo: async (src) => (drawn.push({ svg: src.slice(0, 22), w: 0, h: 0 }), picture), preview: async () => ({ ...picture, image: 'data:image/jpeg;base64,AAAA' }) },
    }
    tools = Object.fromEntries(themeTools(host).map((t) => [t.name, t]))
  })

  it('reach chats on a plan too', () => {
    for (const name of Object.keys(tools)) expect(LENT_TOOLS.has(name)).toBe(true)
  })
  it('show a theme without saving it, then change only what is asked', async () => {
    const r = await run('make_theme', { name: 'Konya', colors, border: { svg: svg() }, pattern: { svg: svg('0 0 64 64') }, scene: { svg: svg('0 0 1000 480') }, send: { svg: svg('-20 -20 40 40') } })
    expect(r.isError).toBeUndefined()
    expect(r.images).toHaveLength(1)
    expect(store.draft()).toMatchObject({ name: 'Konya', dark: { border: { width: 32, height: 48 }, pattern: { width: 64, strength: 0.2 } } })
    expect(store.mine()).toEqual([])
    expect(used).toEqual([])
    // Drawn at the size it is painted, three times over.
    expect(drawn[0]).toMatchObject({ w: 96, h: 144 })
    expect(drawn[0].svg).toContain('<svg width="96" height="144"')
    await run('make_theme', { pattern: null, colors: { background: '#04080e' } })
    const d = store.draft()!.dark as Look
    expect(d.pattern).toBeUndefined()
    expect(d.border).toBeDefined()
    expect(d.colors).toMatchObject({ background: '#04080e', accent: '#3fc3b8' })
  })
  it('say what they changed so it can be read', async () => {
    const r = await run('make_theme', { colors: { ...colors, text: '#1c2b38' } })
    expect(r.content).toContain('text #1c2b38 to ')
    expect((store.draft()!.dark as Look).colors.text).not.toBe('#1c2b38')
  })
  it('save on a yes, and put it on', async () => {
    expect((await run('save_theme', {})).isError).toBe(true)
    await run('make_theme', { name: 'Konya', colors })
    await run('save_theme', { name: 'Konya at night' })
    expect(used).toEqual(['my:konya-at-night'])
    expect(store.draft()).toBeNull()
    // Going on with it changes the same one; one of the app's own is copied.
    await run('make_theme', { start_from: 'my:konya-at-night', colors: { accent: '#e8b85a' } })
    await run('save_theme', {})
    expect(store.mine().map((t) => t.id)).toEqual(['my:konya-at-night'])
    await run('make_theme', { start_from: 'sheki', name: 'My Sheki' })
    expect(store.draft()!.credit).toMatch(/Milošević/)
    await run('save_theme', {})
    expect(store.mine()).toHaveLength(2)
  })
  it('take the photo sent in the chat, or one from its folder, and no other file', async () => {
    await run('make_theme', { colors })
    expect((await run('make_theme', { scene: { photo: 'attached' } })).content).toContain('has sent no picture')
    sent = { mediaType: 'image/png', data: PNG.split(',')[1] }
    expect((await run('make_theme', { scene: { photo: 'attached' } })).isError).toBeUndefined()
    fs.writeFileSync(path.join(dir, 'city.png'), Buffer.from(PNG.split(',')[1], 'base64'))
    expect((await run('make_theme', { scene: { photo: 'city.png' } })).isError).toBeUndefined()
    for (const photo of ['../x.png', '/etc/passwd', 'settings.json']) expect((await run('make_theme', { scene: { photo } })).isError, photo).toBe(true)
  })
  it('explain what is missing and change nothing', async () => {
    expect((await run('make_theme', { colors: { background: '#000000' } })).content).toContain('needs these colors too')
    expect((await run('make_theme', { colors, border: { svg: '<svg/>' } })).content).toContain('viewBox')
    expect((await run('make_theme', { start_from: 'my:gone', colors })).content).toContain('there is no theme')
    expect(store.draft()).toBeNull()
    expect(() => tools.make_theme.parse({ colors: { ...colors, accent: 'red' } })).toThrow()
  })
  it('work only in a chat you write in, and not for helpers', async () => {
    expect((await run('make_theme', { colors }, ctx({ runSubagent: undefined }))).isError).toBe(true)
    allowed = false
    for (const name of Object.keys(tools)) expect((await run(name, name === 'make_theme' ? { colors } : {})).isError).toBe(true)
    expect(store.draft()).toBeNull()
  })
  it('list what there is, with how to make one', async () => {
    add('paper')
    const { content } = await run('read_themes', {})
    expect(content).toContain('my:paper: "Paper"')
    expect(content).toContain('How a theme is made')
    expect((await run('read_themes', { id: 'carpet' })).content).not.toContain('base64')
  })
})
