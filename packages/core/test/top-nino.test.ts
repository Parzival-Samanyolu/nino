import { beforeAll, describe, expect, it } from 'vitest'

// The desktop renderer's own code, outside this package's type check.
type End = { end: number; top: number; height: number; view: number; clear: number; asks: boolean }
let restAt: (e: End) => number
let isQuiet: (tool: string, title?: string) => boolean
beforeAll(async () => {
  ;({ isQuiet } = (await import(new URL('../../../apps/desktop/src/renderer/src/lib/quiet-tools.ts', import.meta.url).href)) as { isQuiet: typeof isQuiet })
  ;({ restAt } = (await import(new URL('../../../apps/desktop/src/renderer/src/lib/chat-rest.ts', import.meta.url).href)) as { restAt: typeof restAt })
})

describe('Nino at the top of the chat', () => {
  const chat: End = { end: 1000, top: 1400, height: 60, view: 600, clear: 130, asks: false }
  // How far below the top of the window it shows.
  const below = (e: End) => e.top - restAt(e)

  it('rests at the end while the newest reply is well below her', () => {
    expect(restAt(chat)).toBe(1000)
  })
  it('never lets the newest reply rest behind her', () => {
    for (const top of [1129, 1100, 1040, 900]) expect(below({ ...chat, top })).toBe(130)
  })
  it('follows a reply that is too long to fit', () => {
    expect(restAt({ ...chat, top: 500, height: 1100 })).toBe(1000)
  })
  it('keeps what it asks you in view, however long', () => {
    expect(below({ ...chat, top: 500, height: 1100, asks: true })).toBe(130)
  })
  it('stays put in a short chat', () => {
    expect(restAt({ ...chat, end: 0, top: 140 })).toBe(0)
    expect(restAt({ ...chat, top: 40 })).toBe(0)
  })
})

describe('the main chat', () => {
  it('hides the tools that hand work on, by their name or by a program’s title for them', () => {
    for (const name of ['task', 'start_work', 'overview']) expect(isQuiet(name)).toBe(true)
    for (const title of ['start_work (nino MCP Server)', 'mcp__nino__start_work', '{"description":"nino/read_chat"}']) expect(isQuiet('tool', title)).toBe(true)
  })
  it('shows everything else', () => {
    expect(isQuiet('bash', 'grep start_work')).toBe(false)
    for (const title of ['Search the web', 'overviews', 'mail_draft (nino)']) expect(isQuiet('tool', title)).toBe(false)
  })
})
