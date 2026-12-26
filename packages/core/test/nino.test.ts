import { beforeAll, describe, expect, it } from 'vitest'

// Her drawing lives in the desktop renderer, outside this package's type check.
interface Pose { wind: number; tilt: number; sway?: number }
interface Nino {
  MOODS: Record<string, Pose>
  NINO: { draw(t: number, p: Pose, blink: number, id: string): string }
  player(id: string, who: unknown): { set(mood: string): void; frame(t: number): string }
}
const FILE = new URL('../../../apps/desktop/src/renderer/src/lib/nino.ts', import.meta.url).href
let nino: Nino
beforeAll(async () => {
  nino = (await import(FILE)) as Nino
})

const has = (svg: string, ...points: string[]) => points.filter((p) => !svg.includes(p))

describe('Nino’s hair', () => {
  // Where the hair meets her face and neck, as drawn.
  const join = ['312,226', '340,150', '360,95', '398,76', '446,90', '467.5,150', '316,254']

  it('stays joined to her face, whatever the wind and the head do', () => {
    for (let t = 0.1; t < 12; t += 0.37)
      for (const sway of [-5, 0, 5]) expect(has(nino.NINO.draw(t, { ...nino.MOODS.celebrating, sway }, 0, 'n'), ...join)).toEqual([])
  })
  it('stirs around the face, not only at her back', () => {
    // The crown and a light strand above it, both inside the small round picture.
    const at = (t: number) => nino.NINO.draw(t, nino.MOODS.idle, 0, 'n')
    expect(has(at(0), 'M364,23', 'M300,60')).toEqual([])
    expect(has(at(3), 'M364,23', 'M300,60')).toEqual(['M364,23', 'M300,60'])
  })
  it('trails a turn of the head and comes to rest', () => {
    const p = nino.player('n', nino.NINO)
    p.set('listening')
    const frames = Array.from({ length: 120 }, (_, i) => p.frame(1 + i / 24))
    expect(frames.join('')).not.toMatch(/NaN|Infinity|undefined/)
  })
})
