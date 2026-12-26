// Draws the menu bar icon's frames from the same drawings the app uses (lib/nino.ts, lib/ali.ts):
// the approved faces with the fine lines left out and the ones that carry the look a little bolder,
// so they stay clear at 16 to 24 points. Writes one sheet a character to src/main/icons.
// Run from the repo root: xvfb-run -a npx electron docs/brand/tray_frames.mjs
import { build } from 'esbuild'
import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import os from 'node:os'

const root = process.cwd()
const PX = 144 // 8 × 18, 9 × 16, 6 × 24
const COLUMNS = 6
/** The sheet, row by row. main/tray.ts plays them by these numbers. */
const FRAMES = [
  ['idle', 0],
  ['happy', 0],
  // Asleep: the eyes shut and the head low.
  ['sleepy', 0],
  // At work: the hair swings out over these, and back over the same ones.
  ...Array.from({ length: 12 }, (_, i) => ['thinking', i / 11]),
  // A blink, over the middle of the swing.
  ['blink', 0.45],
  ['blink', 0.55],
]
const MARKS = { nino: { box: '236 22 280 280', skip: ['M431,160', 'M437,227', 'M297,238', 'M456,72', 'M481,140', 'M300,60', 'M250,312', 'M290,420', 'M352,420', 'M446,414', 'M334,352', 'M469,152'] }, ali: { box: '166 56 280 280', skip: [] } }

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tray-'))
  const lib = path.join(root, 'apps/desktop/src/renderer/src/lib')
  await build({ stdin: { contents: `export * from './nino'\nexport { ALI } from './ali'`, resolveDir: lib, loader: 'ts' }, bundle: true, format: 'esm', outfile: path.join(tmp, 'art.mjs') })
  const { NINO, ALI, MOODS } = await import(pathToFileURL(path.join(tmp, 'art.mjs')))
  const win = new BrowserWindow({ width: PX * COLUMNS, height: PX * Math.ceil(FRAMES.length / COLUMNS), transparent: true, useContentSize: true, frame: false, show: false, webPreferences: { offscreen: true } })
  for (const [name, who] of [['nino', NINO], ['ali', ALI]]) {
    const { box, skip } = MARKS[name]
    const [x, y, w] = box.split(' ').map(Number)
    // A white rim, so she stands out on a dark bar; on a light one it can't be seen.
    const cells = FRAMES.map(([mood, at], i) => {
      // Working she looks at you, not away: at this size her eyes are all there is.
      const pose = mood === 'thinking' || mood === 'blink' ? { ...MOODS.idle, wind: 2.6, brow: 1.5 } : mood === 'sleepy' ? { ...MOODS.sleepy, squint: 1, tilt: -6 } : MOODS[mood]
      const working = mood === 'thinking' || mood === 'blink'
      const t = working ? 1.35 + at * 1.5 : 0
      const sway = working ? Math.sin((at - 0.5) * Math.PI) * 4 : 0
      let art = who.draw(t, { ...pose, sway, tilt: pose.tilt + (working ? sway * 0.5 : 0) }, mood === 'blink' ? 1 : 0, `f${i}`)
      for (const d of skip) art = art.replace(new RegExp(`<path d="${d}[^>]*/>`), '')
      // Bolder: every black shape a little wider, which only the thin ones show.
      art = art.replace(/fill="#000"\/>/g, 'fill="#000" stroke="#000" stroke-width="4" stroke-linejoin="round"/>')
      const r = w / 2, cx = x + r, cy = y + r
      return `<svg viewBox="${x - 15} ${y - 15} ${w + 30} ${w + 30}" width="${PX}" height="${PX}"><clipPath id="c${i}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><circle cx="${cx}" cy="${cy}" r="${r + 15}" fill="#fff"/><g clip-path="url(#c${i})">${art}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#000" stroke-width="13"/></svg>`
    })
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<style>*{margin:0}body{display:flex;flex-wrap:wrap;overflow:hidden;background:transparent}svg{flex:none}</style>${cells.join('')}`))
    await new Promise((r) => setTimeout(r, 400))
    const image = await win.webContents.capturePage()
    fs.writeFileSync(path.join(root, `apps/desktop/src/main/icons/tray-${name}.png`), image.toPNG())
    console.log(name, image.getSize())
  }
  app.quit()
})
