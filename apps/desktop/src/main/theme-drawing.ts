import type { Look } from '@harness/core'

// Main has no page of its own, so its type settings know none of a page's names.
declare const document: any
declare const Image: new () => any

// The functions below run in the hidden page, each on its own: they can use nothing from this file.

export async function drawSvg({ src, width, height, type }: { src: string; width: number; height: number; type: string }) {
  const img = new Image()
  img.src = src
  await img.decode().catch(() => {
    throw new Error('The drawing is not a valid SVG picture. Check that every tag is closed and that the svg tag has xmlns="http://www.w3.org/2000/svg" and a viewBox.')
  })
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, width, height)
  const d = x.getImageData(0, 0, width, height).data
  let seen = 0
  for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 8) seen++
  if (!seen) throw new Error('The drawing came out empty. Check its viewBox and that its shapes have a fill or a stroke.')
  return { image: c.toDataURL(type, 0.88), width, height }
}

export async function flatten({ src, colors, keep, tint, strength }: { src: string; colors: number; keep: 'top' | 'middle' | 'bottom'; tint?: string; strength?: number }) {
  const img = new Image()
  img.src = src
  await img.decode().catch(() => {
    throw new Error('The picture could not be opened.')
  })
  const canvas = (w: number, h: number) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return [c, c.getContext('2d', { willReadFrequently: true })!] as const
  }
  // Cut to the shape of a start page's lower part; a wide photo keeps its own shape.
  const W = 900
  const share = Math.min(0.57, Math.max(0.3, img.naturalHeight / img.naturalWidth))
  const H = Math.round(W * share)
  const sw = img.naturalWidth
  const sh = Math.min(img.naturalHeight, Math.round(sw * share))
  const spare = img.naturalHeight - sh
  const sy = keep === 'top' ? 0 : keep === 'middle' ? Math.round(spare / 2) : spare
  const [, x] = canvas(W, H)
  x.imageSmoothingQuality = 'high'
  x.filter = 'blur(1.4px) saturate(1.12)'
  x.drawImage(img, 0, sy, sw, sh, 0, 0, W, H)
  x.filter = 'none'
  if (tint && strength) {
    x.globalCompositeOperation = 'multiply'
    x.globalAlpha = strength
    x.fillStyle = tint
    x.fillRect(0, 0, W, H)
    x.globalAlpha = 1
    x.globalCompositeOperation = 'source-over'
  }
  const px = x.getImageData(0, 0, W, H).data
  const n = W * H
  // Colors as people see them apart (OKLab).
  const lab = new Float32Array(n * 3)
  const lin = new Float32Array(256)
  for (let i = 0; i < 256; i++) lin[i] = i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4
  for (let i = 0; i < n; i++) {
    const r = lin[px[i * 4]]
    const g = lin[px[i * 4 + 1]]
    const b = lin[px[i * 4 + 2]]
    const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b)
    const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b)
    const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b)
    lab[i * 3] = 0.2105 * l + 0.7936 * m - 0.0041 * s
    lab[i * 3 + 1] = 1.978 * l - 2.4286 * m + 0.4506 * s
    lab[i * 3 + 2] = 0.0259 * l + 0.7828 * m - 0.8087 * s
  }
  // The photo's main colors: k-means, started from colors far apart so small bright ones count too.
  const k = colors
  const mid = new Float32Array(k * 3)
  const dist = (i: number, c: number) => {
    const a = lab[i * 3] - mid[c * 3]
    const b = (lab[i * 3 + 1] - mid[c * 3 + 1]) * 1.6
    const d = (lab[i * 3 + 2] - mid[c * 3 + 2]) * 1.6
    return a * a + b * b + d * d
  }
  const step = Math.max(1, Math.floor(n / 9000))
  mid.set(lab.subarray(0, 3))
  const near = new Float32Array(n).fill(Infinity)
  for (let c = 1; c < k; c++) {
    let far = 0
    let best = -1
    for (let i = 0; i < n; i += step) {
      near[i] = Math.min(near[i], dist(i, c - 1))
      if (near[i] > best) (best = near[i]), (far = i)
    }
    mid.set(lab.subarray(far * 3, far * 3 + 3), c * 3)
  }
  const nearest = (i: number) => {
    let at = 0
    let best = Infinity
    for (let c = 0; c < k; c++) {
      const d = dist(i, c)
      if (d < best) (best = d), (at = c)
    }
    return at
  }
  for (let round = 0; round < 12; round++) {
    const sum = new Float64Array(k * 4)
    for (let i = 0; i < n; i += step) {
      const c = nearest(i)
      sum[c * 4] += lab[i * 3]
      sum[c * 4 + 1] += lab[i * 3 + 1]
      sum[c * 4 + 2] += lab[i * 3 + 2]
      sum[c * 4 + 3]++
    }
    for (let c = 0; c < k; c++) if (sum[c * 4 + 3]) for (let j = 0; j < 3; j++) mid[c * 3 + j] = sum[c * 4 + j] / sum[c * 4 + 3]
  }
  let label = new Uint8Array(n)
  for (let i = 0; i < n; i++) label[i] = nearest(i)
  // Each spot takes the color most around it, so edges get calm.
  const count = new Uint16Array(k)
  for (let round = 0; round < 2; round++) {
    const next = new Uint8Array(n)
    const R = 2
    for (let y = 0; y < H; y++)
      for (let u = 0; u < W; u++) {
        count.fill(0)
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) count[label[Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, u + dx))]]++
        let at = label[y * W + u]
        for (let c = 0; c < k; c++) if (count[c] > count[at]) at = c
        next[y * W + u] = at
      }
    label = next
  }
  // Specks join what is around them.
  const group = new Int32Array(n).fill(-1)
  const stack: number[] = []
  for (let i = 0; i < n; i++) {
    if (group[i] >= 0) continue
    const all = [i]
    group[i] = i
    stack.push(i)
    const edge = new Map<number, number>()
    while (stack.length) {
      const p = stack.pop()!
      const u = p % W
      for (const q of [u > 0 ? p - 1 : -1, u < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q < 0 || q >= n) continue
        if (label[q] === label[p]) {
          if (group[q] < 0) (group[q] = i), all.push(q), stack.push(q)
        } else edge.set(label[q], (edge.get(label[q]) ?? 0) + 1)
      }
    }
    if (all.length < 26 && edge.size) {
      const to = [...edge].sort((a, b) => b[1] - a[1])[0][0]
      for (const p of all) label[p] = to
    }
  }
  // Drawn larger with clean edges: every color's area is enlarged softly, and the strongest wins.
  const by = 2.6
  const BW = Math.round(W * by)
  const BH = Math.round(H * by)
  const paint = Array.from({ length: k }, () => [0, 0, 0, 0])
  for (let i = 0; i < n; i++) for (let j = 0, p = paint[label[i]]; j < 4; j++) p[j] += j < 3 ? px[i * 4 + j] : 1
  const [small, sx] = canvas(W, H)
  const [, bx] = canvas(BW, BH)
  bx.imageSmoothingQuality = 'high'
  const strongest = new Uint8Array(BW * BH)
  const winner = new Uint8Array(BW * BH)
  for (let c = 0; c < k; c++) {
    if (!paint[c][3]) continue
    const m = sx.createImageData(W, H)
    for (let i = 0; i < n; i++) if (label[i] === c) m.data[i * 4 + 3] = 255
    sx.putImageData(m, 0, 0)
    bx.clearRect(0, 0, BW, BH)
    bx.filter = 'blur(2.6px)'
    bx.drawImage(small, 0, 0, BW, BH)
    bx.filter = 'none'
    const got = bx.getImageData(0, 0, BW, BH).data
    for (let i = 0; i < winner.length; i++) if (got[i * 4 + 3] > strongest[i]) (strongest[i] = got[i * 4 + 3]), (winner[i] = c)
  }
  const out = bx.createImageData(BW, BH)
  for (let i = 0; i < winner.length; i++) {
    const p = paint[winner[i]]
    out.data[i * 4] = p[0] / p[3]
    out.data[i * 4 + 1] = p[1] / p[3]
    out.data[i * 4 + 2] = p[2] / p[3]
    out.data[i * 4 + 3] = 255
  }
  bx.putImageData(out, 0, 0)
  // Its top fades, so it grows out of the page instead of ending at a line.
  const FW = 1800
  const FH = Math.round(FW * share)
  const [final, fx] = canvas(FW, FH)
  fx.imageSmoothingQuality = 'high'
  fx.drawImage(bx.canvas, 0, 0, FW, FH)
  const fade = fx.createLinearGradient(0, 0, 0, FH * 0.36)
  fade.addColorStop(0, 'rgb(0 0 0 / 0)')
  fade.addColorStop(0.35, 'rgb(0 0 0 / 0.18)')
  fade.addColorStop(1, 'rgb(0 0 0 / 1)')
  fx.globalCompositeOperation = 'destination-in'
  fx.fillStyle = fade
  fx.fillRect(0, 0, FW, FH)
  return { image: final.toDataURL('image/webp', 0.86), width: FW, height: FH }
}

export async function paintPreview(look: Look) {
  const W = 960
  const H = 640
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const x = c.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  const k = look.colors
  const load = async (src?: string) => {
    if (!src) return null
    const img = new Image()
    img.src = src
    await img.decode()
    return img
  }
  const [border, pattern, scene, send] = await Promise.all([load(look.border?.image), load(look.pattern?.image), load(look.scene?.image), load(look.send?.image)])
  const box = (l: number, t: number, w: number, h: number, r: number, fill: string, line?: string) => {
    x.beginPath()
    x.roundRect(l, t, w, h, r)
    x.fillStyle = fill
    x.fill()
    if (line) (x.strokeStyle = line), x.stroke()
  }
  const say = (text: string, l: number, t: number, color: string, size = 15, weight = 400) => {
    x.fillStyle = color
    x.font = `${weight} ${size}px sans-serif`
    x.fillText(text, l, t)
  }
  box(0, 0, W, H, 0, k.background)
  const top = look.stripe ? 6 : 0
  look.stripe?.forEach((s, i) => box((W / 3) * i, 0, W / 3 + 1, 6, 0, s))
  box(0, top, 72, H, 0, k.rail)
  for (let i = 0; i < 5; i++) box(24, 100 + i * 64, 24, 24, 6, i ? (k.railQuiet ?? k.quiet) : (k.railText ?? k.text))
  let left = 72
  if (border && look.border) {
    const { width, height } = look.border
    for (let y = top; y < H; y += height) x.drawImage(border, left, y, width, height)
    left += width
  }
  const mid = (left + W) / 2
  if (scene) {
    const h = ((W - left) * scene.naturalHeight) / scene.naturalWidth
    x.drawImage(scene, left, H - h, W - left, h)
  }
  if (pattern && look.pattern) {
    const p = document.createElement('canvas')
    p.width = W - left
    p.height = 220
    const px = p.getContext('2d')!
    const { width, height, strength } = look.pattern
    for (let y = 0; y < 220; y += height) for (let u = 0; u < p.width; u += width) px.drawImage(pattern, u, y, width, height)
    const g = px.createLinearGradient(0, 0, 0, 220)
    g.addColorStop(0, '#000')
    g.addColorStop(1, '#0000')
    px.globalCompositeOperation = 'destination-in'
    px.fillStyle = g
    px.fillRect(0, 0, p.width, 220)
    x.globalAlpha = strength
    x.drawImage(p, left, top)
    x.globalAlpha = 1
  }
  const ring = (r: number, fill: string) => (x.beginPath(), x.arc(mid, 72, r, 0, 7), (x.fillStyle = fill), x.fill())
  if (look.stripe) (ring(52, look.stripe[2]), ring(49, look.stripe[1]), ring(46, look.stripe[0]), ring(43, k.background))
  ring(40, '#fff')
  say('Nino', mid - 17, 77, '#111', 15, 700)
  box(W - 330, 150, 300, 38, 16, k.accent)
  say('Words on a button or bubble', W - 312, 174, k.onAccent)
  say('Text on the page, and ', left + 28, 224, k.text)
  say('a link', left + 186, 224, k.link ?? k.accent, 15, 600)
  say('Small, quiet text', left + 28, 248, k.quiet, 13)
  box(left + 28, 266, 300, 30, 6, k.panel, k.line)
  say('− an error or a removed line', left + 38, 286, k.danger, 14)
  box(left + 28, 300, 300, 30, 6, k.panel, k.line)
  say('+ an added line', left + 38, 320, k.added, 14)
  box(left + 28, H - 116, W - left - 56, 92, 14, k.panel, k.outline)
  say('Message Nino…', left + 46, H - 84, k.quiet)
  box(left + 44, H - 62, 64, 26, 8, k.raised)
  if (send) x.drawImage(send, W - 88, H - 74, 44, 44)
  else box(W - 82, H - 68, 34, 34, 9, k.accent)
  const icon = look.send?.icon ?? k.onAccent
  x.strokeStyle = icon
  x.lineWidth = 2.4
  x.beginPath()
  const [ax, ay] = send ? [W - 66, H - 52] : [W - 65, H - 51]
  x.moveTo(ax, ay + 7)
  x.lineTo(ax, ay - 7)
  x.moveTo(ax - 6, ay - 1)
  x.lineTo(ax, ay - 7)
  x.lineTo(ax + 6, ay - 1)
  x.stroke()
  return { image: c.toDataURL('image/jpeg', 0.85), width: W, height: H }
}
