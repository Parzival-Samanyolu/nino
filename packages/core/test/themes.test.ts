import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { apart, BUILTIN_THEMES, contrast, DEFAULT_THEME, defaultSettings, dress, DRESS_VARS, fromLch, legible, lookOf, mix, parseSettings, picturesOf, readable, readTheme, ThemeError, toLch, writeTheme, type Colors, type Look, type ThemeFile } from '../src/index.js'

const DIR = path.join(import.meta.dirname, '../../../apps/desktop/resources/themes')
const file = (id: string) => fs.readFileSync(path.join(DIR, `${id}.ninotheme`), 'utf8')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const colors: Colors = { background: '#0b1722', rail: '#07101a', panel: '#11212f', raised: '#1a3144', line: '#254358', outline: '#6d8ea4', text: '#eef7fb', quiet: '#a3bccb', accent: '#2cc0e8', onAccent: '#04202b', danger: '#ff8a90', added: '#7ccb5b' }
const theme = (dark: Partial<Look> = {}, more: object = {}) => ({ format: 'nino-theme', version: 1, name: 'My city', dark: { colors, ...dark }, ...more })
const reason = (t: unknown) => {
  try {
    readTheme(typeof t === 'string' ? t : JSON.stringify(t))
  } catch (e) {
    return (e as ThemeError).reason
  }
  return 'fine'
}

/** Everything a person has to be able to read, at the least WCAG AA. */
function checkReadable(look: Look) {
  const { vars: v } = dress('x', look)
  const at = (fg: string, bg: string, least: number) => expect(contrast(v[fg], v[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(least)
  for (const bg of ['--bg', '--bg-side', '--panel', '--panel-2', '--code-bg']) at('--text', bg, 7)
  for (const bg of ['--selected', '--accent-soft', '--add-bg', '--del-bg']) at('--text', bg, 4.5)
  for (const bg of ['--bg', '--bg-side', '--panel', '--panel-2']) at('--muted', bg, 4.5)
  for (const bg of ['--bg', '--panel']) at('--accent', bg, 4.5)
  at('--on-accent', '--accent-strong', 4.5)
  at('--control-border', '--bg', 3)
  for (const [fg, bg] of [['--add', '--add-bg'], ['--del', '--del-bg'], ['--danger', '--bg'], ['--danger', '--panel']]) at(fg, bg, 4.5)
  at('--rail-text', '--rail-bg', 4.5)
  at('--rail-quiet', '--rail-bg', 4.5)
  // Errors never look like the theme's own color, or like added lines.
  expect(apart(v['--danger'], v['--accent-strong'])).toBeGreaterThan(0.05)
  expect(apart(v['--danger'], v['--accent'])).toBeGreaterThan(0.05)
  expect(apart(v['--danger'], v['--add'])).toBeGreaterThan(0.1)
}

describe('colors', () => {
  it('counts contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1)
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
  })
  it('goes to OKLCH and back', () => {
    for (const c of ['#8e1f2b', '#2cc0e8', '#7ccb5b', '#101010']) expect(apart(fromLch(toLch(c)), c)).toBeLessThan(0.004)
  })
  it('changes a color only as far as it takes', () => {
    expect(legible('#eeeeee', ['#111111'], 7)).toBe('#eeeeee')
    const c = legible('#3355aa', ['#101010'], 4.5)
    expect(contrast(c, '#101010')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(c, '#101010')).toBeLessThan(5.2)
  })
})

describe("the app's own themes", () => {
  it('are all there, in the same format as anybody else\'s', () => {
    // `small` holds their scenes at the size of a card.
    expect(fs.readdirSync(DIR).filter((f) => f !== 'small').sort()).toEqual(BUILTIN_THEMES.map((id) => `${id}.ninotheme`).sort())
  })
  it.each([...BUILTIN_THEMES])('%s can be read, and needs no change', (id) => {
    const { theme: t, changed } = readTheme(file(id))
    expect(changed).toEqual([])
    for (const look of [t.light, t.dark]) if (look) checkReadable(look)
  })
  it('the main theme has a light and a dark look', () => {
    const t = readTheme(file(DEFAULT_THEME)).theme
    expect(lookOf({ id: DEFAULT_THEME, ...t }, true)).toBe(t.dark)
    expect(lookOf({ id: DEFAULT_THEME, ...t }, false)).toBe(t.light)
    const one = readTheme(file('caspian')).theme
    expect(lookOf({ id: 'caspian', ...one }, false)).toBe(one.dark)
  })
  it('credit the photos they were drawn from', () => {
    for (const id of ['yanar-dag', 'old-city', 'sheki', 'goygol']) expect(readTheme(file(id)).theme.credit).toMatch(/Wikimedia Commons, CC BY-SA [34]\.0/)
  })
})

describe('a theme from somebody else', () => {
  it('comes back the way it was written', () => {
    const t = theme({ stripe: ['#112233', '#445566', '#778899'], mark: 'star', send: { image: PNG, icon: '#ffffff' } }, { by: 'Ada', credit: 'Photo by Ada' })
    const { theme: read } = readTheme(JSON.stringify(t))
    expect(read).toEqual({ ...t, dark: { ...t.dark, colors: { ...colors } } })
    expect(readTheme(writeTheme(read)).theme).toEqual(read)
  })
  it('keeps nothing that is not part of a theme', () => {
    const t = theme({ script: 'alert(1)', css: 'body{}' } as object, { run: 'rm -rf /', url: 'https://example.com', __proto__x: 1 })
    expect(JSON.stringify(readTheme(JSON.stringify(t)).theme)).not.toMatch(/alert|body|rm -rf|example|__proto__x/)
  })
  it('takes pictures only as picture data', () => {
    const svg = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}`
    const html = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>'.repeat(3)).toString('base64')}`
    for (const image of ['https://example.com/a.png', 'file:///etc/passwd', 'nino-media://file/x', svg, html, 'x");background:url(https://example.com']) expect(reason(theme({ scene: { image } })), image).toBe('broken')
    expect(reason(theme({ scene: { image: PNG } }))).toBe('fine')
  })
  it('refuses pictures far too large to show', () => {
    const big = Buffer.from(PNG.split(',')[1], 'base64')
    big.writeUInt32BE(60_000, 16)
    big.writeUInt32BE(60_000, 20)
    expect(reason(theme({ scene: { image: `data:image/png;base64,${big.toString('base64')}` } }))).toBe('broken')
  })
  it('takes colors only as #rrggbb, so nothing else reaches the page', () => {
    for (const c of ['red', 'url(https://example.com)', '#fff;}body{display:none', 'var(--x)', '#12345']) expect(reason({ ...theme(), dark: { colors: { ...colors, accent: c } } }), c).toBe('broken')
  })
  it('says what is wrong with a file that is no theme', () => {
    expect(reason('hello')).toBe('not-a-theme')
    expect(reason('null')).toBe('not-a-theme')
    expect(reason({ name: 'package' })).toBe('not-a-theme')
    expect(reason({ ...theme(), version: 2 })).toBe('newer')
    expect(reason({ ...theme(), name: '   ' })).toBe('broken')
    expect(reason({ ...theme(), dark: undefined })).toBe('broken')
  })
  it('cleans the names and credits it shows', () => {
    const t = readTheme(JSON.stringify({ ...theme(), name: `  A\u202Eb\n ${'x'.repeat(80)}`, by: '\u0000Ada' })).theme
    expect(t.name).toHaveLength(40)
    expect(t.name).toMatch(/^A b x/)
    expect(t.by).toBe('Ada')
  })
})

describe('colors nobody could read', () => {
  const bad = (more: Partial<Colors>) => readable({ ...colors, ...more })
  it('are put right, and said', () => {
    const r = bad({ text: '#223344', quiet: '#1a2a3a', onAccent: '#2cc0e8', danger: '#11212f', added: '#0b1722' })
    checkReadable({ colors: r.colors })
    expect(r.changed.map((c) => c.name)).toEqual(expect.arrayContaining(['text', 'quiet', 'danger', 'added']))
  })
  it('errors stay apart from a red theme', () => {
    for (const accent of ['#c2324a', '#ff8f86', '#b3261e', '#e0453a']) {
      const r = bad({ accent, onAccent: '#ffffff', danger: accent })
      checkReadable({ colors: r.colors })
    }
  })
  it('works from whatever colors it gets', () => {
    // A small, repeatable stream of random colors.
    let seed = 7
    const any = () => `#${((seed = (seed * 1103515245 + 12345) % 2147483648) % 0xffffff).toString(16).padStart(6, '0')}`
    for (let i = 0; i < 150; i++) {
      const c = Object.fromEntries(Object.keys(colors).map((k) => [k, any()])) as Colors
      const once = readable(c)
      checkReadable({ colors: once.colors })
      checkReadable({ colors: readable(once.colors).colors })
    }
  })
})

describe('what a window gets', () => {
  it('only variables it also knows to clear', () => {
    for (const id of BUILTIN_THEMES) {
      const t = readTheme(file(id)).theme
      for (const look of [t.light, t.dark]) if (look) expect(DRESS_VARS).toEqual(expect.arrayContaining(Object.keys(dress(id, look).vars)))
    }
  })
  it('a picture address cannot leave its url()', () => {
    const v = dress('x', { colors, scene: { image: 'a");}*{x:y' } }).vars['--scene']
    expect(v).toBe('url("a);}*{x:y")')
  })
  it('names its picture parts', () => {
    const t = readTheme(file('carpet')).theme as ThemeFile
    expect(Object.keys(picturesOf(t.light!)).sort()).toEqual(['border', 'pattern', 'scene', 'send'])
    expect(dress('carpet', t.light!).parts).toBe('stripe mark border pattern scene send')
    expect(dress('carpet', t.light!).base).toBe('light')
  })
})

describe('the theme setting', () => {
  it('starts with Azerbaijan', () => {
    expect(defaultSettings().appearance).toMatchObject({ theme: 'azerbaijan', themeMode: 'system' })
  })
  it('switches everyone once, and only once', () => {
    for (const theme of ['system', 'light', 'dark', 'oled', 'sepia']) expect(parseSettings({ appearance: { theme } }).appearance.theme).toBe('azerbaijan')
    const back = parseSettings({ appearance: { theme: 'dark' } })
    back.appearance.theme = 'dark'
    expect(parseSettings(JSON.parse(JSON.stringify(back))).appearance.theme).toBe('dark')
  })
  it('leaves high contrast to those who need it', () => {
    expect(parseSettings({ appearance: { theme: 'contrast' } }).appearance.theme).toBe('contrast')
  })
  it('takes your own themes by id', () => {
    expect(parseSettings({ appearance: { colorThemes: true, theme: 'my:city-at-night' } }).appearance.theme).toBe('my:city-at-night')
    expect(parseSettings({ appearance: { colorThemes: true, theme: 'my:../../x' } }).appearance.theme).toBe('azerbaijan')
  })
})
