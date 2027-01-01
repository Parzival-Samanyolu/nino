import { beforeAll, describe, expect, it } from 'vitest'
import type { Lang } from '../src/i18n'
import { defaultSettings, type Settings } from '../src/settings/schema.js'

// The settings tree lives in the desktop renderer (TSX, outside this package's type check), so it
// is imported by a computed path and typed here. `lib/api` reads `window.harness` on import.
interface SearchHit {
  tabId: string
  sectionId: string
  rows: string[]
  label: string
}
interface Tree {
  searchSettings(query: string, lang: Lang, limit?: number, s?: Settings): SearchHit[]
  visibleTabs(s?: Settings): { id: string; sections: { id: string; closed?: boolean }[] }[]
  resolvePage(id: string, s?: Settings): string
}
const TREE = new URL('../../../apps/desktop/src/renderer/src/components/settings/tree.tsx', import.meta.url).href
const TEXT = new URL('../../../apps/desktop/src/renderer/src/lib/text.ts', import.meta.url).href
let tree: Tree
let fold: (s: string) => string

beforeAll(async () => {
  ;(globalThis as { window?: unknown }).window ??= { harness: {} }
  tree = (await import(/* @vite-ignore */ TREE)) as Tree
  fold = ((await import(/* @vite-ignore */ TEXT)) as { fold: typeof fold }).fold
  // It compiles the whole settings page, which takes a slow computer more than the usual ten seconds.
}, 120_000)

const labels = (q: string, lang: Lang) => tree.searchSettings(q, lang, 50).map((h) => h.label)

describe('settings search fold', () => {
  it('maps Azerbaijani ə to e and Turkish dotted and dotless i to i', () => {
    expect(fold('Şifrə')).toBe('sifre')
    expect(fold('Əmrlər')).toBe('emrler')
    expect(fold('İzinler Kullanım')).toBe('izinler kullanim')
  })
})

describe('settings search', () => {
  it('finds an Azerbaijani label typed without ə', () => {
    expect(labels('slash emrleri', 'az')).toContain('Slash əmrləri')
  })

  it('finds Turkish labels typed without İ or ı', () => {
    expect(labels('izinler', 'tr')).toContain('İzinler')
    expect(labels('kullanim', 'tr')).toContain('Kullanım')
  })

  it('finds a Russian label', () => {
    const hits = tree.searchSettings('Язык', 'ru', 50)
    const row = hits.find((h) => h.label === 'Язык' && h.sectionId === 'appearance')
    expect(row?.rows).toEqual(expect.arrayContaining(['Язык', 'Language']))
  })

  it('finds a translated section by its English name', () => {
    const hit = tree.searchSettings('slash commands', 'ru', 50).find((h) => h.sectionId === 'skills.commands' && h.rows.length)
    expect(hit?.label).toBe('Слэш-команды')
    // The page's Section sets data-row to the English title, which search tries after the translated one.
    expect(hit?.rows).toContain('Slash commands')
  })
})

describe('Extras', () => {
  const EXTRA = ['bots', 'gateways.whatsapp', 'model.moa', 'providers.local']
  const shown = (s: Settings) => tree.visibleTabs(s).flatMap((t) => [t.id, ...t.sections.map((p) => p.id)])

  it('are off: one closed line at the end of System, and nowhere else', () => {
    const s = defaultSettings()
    for (const id of EXTRA) expect(shown(s)).not.toContain(id)
    expect(tree.visibleTabs(s).find((t) => t.id === 'system')!.sections.at(-1)).toMatchObject({ id: 'extras', closed: true })
  })

  it('are found by searching for them, in every language', () => {
    const s = defaultSettings()
    for (const lang of ['en', 'az', 'tr', 'ru'] as Lang[])
      for (const q of ['bots', 'whatsapp', 'mix', 'local models']) expect(tree.searchSettings(q, lang, 50, s).map((h) => h.sectionId), `${q} in ${lang}`).toContain('extras')
    expect(tree.searchSettings('memory', 'en', 50, s).map((h) => h.sectionId)).not.toContain('extras')
  })

  it('come back to their old places when switched on, and old links to them lead to the switch', () => {
    const s = defaultSettings()
    for (const id of EXTRA) expect(tree.resolvePage(id, s)).toBe('extras')
    s.botOptions.enabled = s.extras.mix = s.extras.localModels = true
    for (const id of EXTRA) expect(shown(s)).toContain(id)
    expect(tree.resolvePage('model.moa', s)).toBe('model.moa')
  })
})
