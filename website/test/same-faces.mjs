// Paints Nino and Ali both ways, as the app's SVG and on the canvas, in many poses, and compares the pictures.
// PLAYWRIGHT=<folder with playwright> CHROME=<browser> node test/same-faces.mjs
import { createRequire } from 'node:module'
import path from 'node:path'
const { chromium } = createRequire(process.env.PLAYWRIGHT || import.meta.url)('playwright')
const page0 = 'file://' + path.resolve(path.dirname(new URL(import.meta.url).pathname), '../dist/index.html')
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--headless=shell'] })
const p = await b.newPage({ viewport: { width: 800, height: 700 }, reducedMotion: 'reduce' })
await p.goto(page0)
const out = await p.evaluate(async () => {
  const { CAST, MOODS, ninoOutline, paint } = NinoFaces, S = 600, res = []
  const cv = () => Object.assign(document.createElement('canvas'), { width: S, height: S })
  for (const who of ['nino', 'ali']) for (const light of [false, true]) for (const [i, m] of Object.keys(MOODS).entries()) for (const t of [0, 3.37 + i * 1.71]) {
    const pose = { ...MOODS[m], sway: t ? 3.1 - i : 0 }, blink = i === 2 && t ? 0.95 : i === 4 ? 0.4 : 0
    const svg = CAST[who].who.draw(t, pose, blink, 'q')
    const img = new Image()
    img.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="${S}" height="${S}"><rect width="600" height="600" fill="#888"/>${light ? ninoOutline(svg) : ''}${svg}</svg>`)
    await img.decode()
    const a = cv().getContext('2d'), c = cv().getContext('2d'), d = cv().getContext('2d')
    a.drawImage(img, 0, 0)
    paint(c, who, t, pose, blink, [0, 0, 600, 600], light)
    d.fillStyle = '#888'; d.fillRect(0, 0, S, S); d.drawImage(c.canvas, 0, 0)
    const x = a.getImageData(0, 0, S, S).data, y = d.getImageData(0, 0, S, S).data
    // Edges are smoothed a little differently; a real difference shows as a pixel that has no match beside it.
    let off = 0
    for (let j = 1; j < S - 1; j++) for (let k = 1; k < S - 1; k++) {
      let best = 255
      for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) best = Math.min(best, Math.abs(x[(j * S + k) * 4] - y[((j + v) * S + k + u) * 4]))
      if (best > 90) off++
    }
    res.push([who, m, t.toFixed(1), light, off])
  }
  return res
})
const bad = out.filter((r) => r[4] > 0)
console.log(out.length, 'pictures compared,', bad.length, 'different')
for (const r of bad) console.log(...r)
await b.close()
process.exitCode = bad.length ? 1 : 0
