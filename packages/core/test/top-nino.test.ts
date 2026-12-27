import { beforeAll, describe, expect, it } from 'vitest'

// The desktop renderer's own code, outside this package's type check.
type End = { end: number; top: number; height: number; view: number; clear: number; asks: boolean }
let restAt: (e: End) => number
beforeAll(async () => {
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
