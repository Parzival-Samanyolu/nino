// Nino and Ali painted on a canvas instead of as SVG text, so a phone can keep up. The shapes and every
// movement are the app's (nino.ts, ali.ts); test/same-faces.mjs checks that both ways give the same picture.
import { MOODS, clamp, player, L as N, HAIR, NEAR as NNEAR, FAR as NFAR, type Pose, type Gaze, type NinoMood } from './nino'
import { L as A, NEAR as ANEAR, FAR as AFAR } from './ali'

type Ctx = CanvasRenderingContext2D
const RAD = Math.PI / 180
const turn = (c: Ctx, deg: number, x: number, y: number) => { c.translate(x, y); c.rotate(deg * RAD); c.translate(-x, -y) }
/** Moves a point: reads and writes P[0], P[1]. No objects are made while she moves. */
type Move = (x: number, y: number) => void
const P = [0, 0]
interface Shape {
  ops: string
  at: Float32Array
  fill: string | null
  stroke?: { color: string; width: number; cap: CanvasLineCap; join: CanvasLineJoin }
  circle?: [number, number, number]
  rect?: [number, number, number, number, number]
  /** Part of the outer line, so it gets the light edge. */
  rim?: boolean
  /** Degrees, and the point it turns around. */
  turn?: [number, number, number]
}

const shapeOf = (d: string): Shape => {
  let ops = ''
  const at: number[] = []
  for (const [, op, rest] of d.matchAll(/([MCLZ])([^MCLZ]*)/g)) {
    const n = (rest.match(/-?[\d.]+/g) ?? []).map(Number)
    at.push(...n)
    ops += op === 'Z' ? 'Z' : op.repeat(n.length / (op === 'C' ? 6 : 2))
  }
  return { ops, at: new Float32Array(at), fill: '#000' }
}
/** The drawing's own small SVG: paths, circles and rounded rects, some in groups that pass their style on. */
const shapes = (svg: string): Shape[] => {
  const out: Shape[] = [], up: Record<string, string>[] = [{}]
  for (const [tag, end, kind] of svg.matchAll(/<(\/?)(path|circle|rect|g)[^>]*>/g)) {
    if (end) { up.pop(); continue }
    const a: Record<string, string> = { ...up[up.length - 1] }
    for (const [, k, v] of tag.matchAll(/ ([\w-]+)="([^"]*)"/g)) a[k] = v
    if (kind === 'g') { up.push(a); continue }
    const s: Shape = kind === 'path' ? shapeOf(a.d) : { ops: '', at: new Float32Array(0), fill: '#000' }
    if (kind === 'circle') s.circle = [+a.cx, +a.cy, +a.r]
    if (kind === 'rect') s.rect = [+a.x, +a.y, +a.width, +a.height, +a.rx]
    s.fill = a.fill === 'none' ? null : a.fill ?? '#000'
    if (a.stroke) s.stroke = { color: a.stroke, width: +(a['stroke-width'] ?? 1), cap: (a['stroke-linecap'] as CanvasLineCap) ?? 'butt', join: (a['stroke-linejoin'] as CanvasLineJoin) ?? 'miter' }
    if (a.transform) s.turn = a.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number, number]
    out.push(s)
  }
  return out
}

/** While true, everything is painted white and a little larger: the light edge on dark grounds. */
let edge = false
/** How many of the hair's points are done in this picture; each has its own share of the wind (nino.ts). */
let strand = 0
const EDGE = 7
const trace = (c: Ctx, s: Shape, f?: Move) => {
  const { ops, at } = s
  c.beginPath()
  for (let i = 0, k = 0; k < ops.length; k++) {
    const op = ops.charCodeAt(k)
    if (op === 90) { c.closePath(); continue }
    let x = at[i++], y = at[i++]
    if (f) { f(x, y); x = P[0]; y = P[1] }
    if (op === 77) c.moveTo(x, y)
    else if (op === 76) c.lineTo(x, y)
    else {
      let x2 = at[i++], y2 = at[i++], x3 = at[i++], y3 = at[i++]
      if (f) { f(x2, y2); x2 = P[0]; y2 = P[1]; f(x3, y3); x3 = P[0]; y3 = P[1] }
      c.bezierCurveTo(x, y, x2, y2, x3, y3)
    }
  }
}
const put = (c: Ctx, s: Shape, f?: Move) => {
  // Only the shapes that make her outline need the light edge; the rest lies inside it.
  if (edge && !s.rim) { strand += s.at.length / 2; return }
  if (s.circle || s.rect) {
    c.beginPath()
    if (s.circle) c.arc(...s.circle, 0, 7)
    else if (s.turn) { c.save(); turn(c, ...s.turn); c.roundRect(...s.rect!); c.restore() }
    else c.roundRect(...s.rect!)
  } else trace(c, s, f)
  if (edge) { c.fillStyle = c.strokeStyle = '#fff'; c.lineWidth = EDGE; c.lineCap = 'butt'; c.lineJoin = 'round'; c.fill(); c.stroke(); return }
  if (s.fill) { c.fillStyle = s.fill; c.fill() }
  if (s.stroke) { c.strokeStyle = s.stroke.color; c.lineWidth = s.stroke.width; c.lineCap = s.stroke.cap; c.lineJoin = s.stroke.join; c.stroke() }
}
const all = (c: Ctx, list: Shape[], f?: Move) => { for (const s of list) put(c, s, f) }

// ---------- eyes ----------
type Eye = typeof NNEAR
const eyeOf = (e: Eye) => ({ e, clip: shapeOf(e.clip), upper: shapeOf(e.upper), lower: shapeOf(e.lower), crease: shapeOf(e.crease), extra: e.extra.map((d) => shapeOf(d)), closed: shapeOf(e.closed) })
const paintEye = (c: Ctx, { e, clip, upper, lower, crease, extra, closed }: ReturnType<typeof eyeOf>, b: number, gx: number, gy: number) => {
  if (b > 0.82) return put(c, closed)
  const sq: Move = (x, y) => { P[0] = x; P[1] = e.base + (y - e.base) * (1 - b * 0.8) }
  {
    const ix = e.ix + gx * e.gs, iy = e.iy + gy + b * 4
    c.save()
    trace(c, clip, sq); c.clip()
    c.fillStyle = '#000'; c.beginPath(); c.arc(ix, iy, e.r, 0, 7); c.fill()
    c.fillStyle = '#fff'; c.beginPath(); c.arc(ix - 4, iy - 3.3 - Math.min(0, gy) * 0.9 + b * 3.5, e.hr, 0, 7); c.fill()
    c.restore()
  }
  put(c, upper, sq); put(c, lower)
  put(c, crease, (x, y) => { P[0] = x; P[1] = y + b * 5 })
  for (const s of extra) put(c, s, sq)
}
const open: Shape = { ops: 'MCCCCZ', at: new Float32Array(26), fill: '#000' }
const talking = (t: number, p: Pose) => p.talk * clamp(0.42 + 0.4 * Math.sin(t * 13) + 0.3 * Math.sin(t * 7.3 + 1))

// ---------- Nino ----------
const nino = {
  neck: shapes(N.neck), top: shapes(N.top), head: shapes(N.face + N.contour + N.nose), mouth: shapes(N.mouth), brows: shapes(N.brows),
  near: eyeOf(NNEAR), far: eyeOf(NFAR), hair: shapes(N.hair + N.shine), ear: shapes(N.ear),
}
// The one light in the hair that runs out through its edge.
const TIPS = [3]
for (const s of [...nino.neck, ...nino.top, ...nino.head, ...nino.hair.filter((_, i) => i < 3 || TIPS.includes(i - 3))]) s.rim = true
// The points of the shadow under her jaw that go with the jaw.
const JAW = new Set(['350,288', '376,298', '402,305', '434,306'])
const isJaw = (s: Shape) => s.at[0] === 350 && s.at[1] === 288
const hairMove = (t: number, p: Pose): Move => {
  const air = clamp(t) * Math.sqrt(p.wind) * (0.8 + 0.2 * Math.sin(t * 0.47)), swing = (p.sway ?? 0) * RAD, pts = HAIR.points
  strand = 0
  return () => {
    const { x, y, far, free, tail } = pts[strand++]
    let dx = 0, dy = 0
    if (tail) {
      const a = t * 2.2 - (285 - x) / 85 - y / 260
      dx = p.wind * tail * 9 * Math.sin(a * 0.8 + 1)
      dy = p.wind * tail * (17 * Math.sin(a) + 5 * Math.sin(a * 1.9))
    }
    if (free && air) {
      const a = t * 2.1 - far / 48 - x / 210
      dx += air * free * (9 * Math.sin(a) + 3 * Math.sin(a * 2.3 + 0.7))
      dy += air * free * (8 * Math.sin(a * 0.9 + 1.3) + 3 * Math.sin(a * 1.9))
    }
    if (swing) {
      const k = Math.max(free, tail)
      dx -= (y - 130) * swing * k
      dy += (x - 400) * swing * k
    }
    P[0] = x + dx; P[1] = y + dy
  }
}
type Paint = (c: Ctx, t: number, p: Pose, blink: number) => void
const paintNino: Paint = (c, t, p, blink) => {
  const breath = Math.sin(t * 1.7), talk = talking(t, p)
  const lip: Move = (x, y) => { const u = (x - 428) / 25; P[0] = x + u * p.smile * 3; P[1] = y - p.smile * (u * u * 5 - 1.5) }
  const tilt = p.tilt + 0.5 * Math.sin(t * 0.9), cos = Math.cos(tilt * RAD), sin = Math.sin(tilt * RAD)
  const jaw: Move = (x, y) => {
    if (!JAW.has(x + ',' + y)) { P[0] = x; P[1] = y; return }
    P[0] = 400 + (x - 400) * cos - (y - 320) * sin; P[1] = 320 + (x - 400) * sin + (y - 320) * cos - breath * 0.6
  }
  c.save(); c.translate(0, breath * -0.9)
  for (const s of nino.neck) put(c, s, isJaw(s) ? jaw : undefined)
  all(c, nino.top)
  c.restore()
  c.save(); c.translate(0, breath * -1.5); turn(c, tilt, 400, 320)
  all(c, nino.head)
  put(c, nino.mouth[0], lip)
  if (talk > 0.06) {
    open.at.set([405, 251.5, 416, 253, 430, 252, 437, 251, 442, 251.5, 446, 250.5, 449, 248.5, 449, 252 + 11 * talk, 441, 255 + 15 * talk, 431, 256 + 15 * talk, 421, 257 + 11 * talk, 411, 255 + 3 * talk, 405, 251.5])
    put(c, open, lip)
  }
  put(c, nino.mouth[1], (x, y) => { lip(x, y); P[1] += talk * 9 })
  all(c, nino.brows, (x, y) => { const inner = x < 420 ? (x - 337) / 63 : (469 - x) / 35; P[0] = x; P[1] = y - p.brow - p.worry * (inner * 8 - 3) })
  const b = Math.max(blink, p.squint)
  if (!edge) { paintEye(c, nino.near, b, p.gx, p.gy); paintEye(c, nino.far, b, p.gx, p.gy) }
  all(c, nino.hair, hairMove(t, p))
  all(c, nino.ear)
  c.restore()
}

// ---------- Ali ----------
const ali = {
  neck: shapes(A.neck), body: shapes(A.body), head: shapes(A.face + A.contour + A.nose), mouth: shapes(A.mouth), beard: shapes(A.beard), brows: shapes(A.brows),
  near: eyeOf(ANEAR), far: eyeOf(AFAR), hair: shapes(A.hair), shine: shapes(A.shine), ear: shapes(A.ear),
}
for (const s of [...ali.neck, ...ali.body, ...ali.head, ...ali.hair]) s.rim = !s.circle && !s.rect
const isShade = (s: Shape) => s.at[0] === 331 && s.at[1] === 289
const paintAli: Paint = (c, t, p, blink) => {
  const wind: Move = (x, y) => {
    const k = p.wind * clamp((Math.hypot(x - 395, y - 200) - 112) / 70), a = t * 2 + x / 60 - y / 80
    P[0] = x + k * 1.6 * Math.sin(a * 0.8 + 1); P[1] = y + k * 2.4 * Math.sin(a)
  }
  const breath = Math.sin(t * 1.7), talk = talking(t, p)
  const smile = (lift: number): Move => (x, y) => { const u = (x - 427) / 30; P[0] = x + u * p.smile * 2.5; P[1] = y - p.smile * (u * u * lift - 1.2) }
  const lip = smile(4), grin = smile(2.6)
  const tilt = p.tilt + 0.5 * Math.sin(t * 0.9), cos = Math.cos(tilt * RAD), sin = Math.sin(tilt * RAD)
  const jaw: Move = (x, y) => {
    if (y > 330) { P[0] = x; P[1] = y; return }
    P[0] = 390 + (x - 390) * cos - (y - 320) * sin; P[1] = 320 + (x - 390) * sin + (y - 320) * cos - breath * 0.6
  }
  c.save(); c.translate(665, 25); c.scale(-0.96, 0.96)
  c.save(); c.translate(0, breath * -0.9)
  for (const s of ali.neck) put(c, s, isShade(s) ? jaw : undefined)
  all(c, ali.body)
  c.restore()
  c.translate(0, breath * -1.5); turn(c, tilt, 390, 320)
  all(c, ali.head)
  put(c, ali.mouth[0], lip)
  if (talk > 0.06) {
    open.at.set([399, 267.5, 410, 270, 422, 266.5, 432, 264.5, 440, 264.5, 448, 263.5, 453, 262.5, 452, 267 + 10 * talk, 444, 271 + 14 * talk, 432, 272 + 14 * talk, 419, 273 + 11 * talk, 407, 271 + 4 * talk, 399, 267.5])
    put(c, open, lip)
  }
  put(c, ali.mouth[1], (x, y) => { lip(x, y); P[1] += talk * 10 })
  put(c, ali.mouth[2], (x, y) => { lip(x, y); P[1] += talk * 5 })
  all(c, ali.beard, (x, y) => { grin(x, y); P[0] += ((x - 427) / 45) * talk * 1.5; P[1] -= talk * 2 })
  all(c, ali.brows, (x, y) => { const inner = x < 420 ? (x - 334) / 73 : (467 - x) / 37; P[0] = x; P[1] = y - p.brow - p.worry * (inner * 8 - 3) })
  const b = Math.max(blink, p.squint)
  if (!edge) { paintEye(c, ali.near, b, p.gx, p.gy); paintEye(c, ali.far, b, p.gx, p.gy) }
  all(c, ali.hair, wind); all(c, ali.shine, wind)
  all(c, ali.ear)
  c.restore()
}

const PAINT = { nino: paintNino, ali: paintAli }
export type Who = keyof typeof PAINT
/** Paints one picture. `box` is the part of the 600 by 600 drawing that fills the canvas. */
export function paint(c: Ctx, who: Who, t: number, p: Pose, blink: number, box: number[], light: boolean) {
  const k = c.canvas.width / box[2]
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  c.setTransform(k, 0, 0, k, -box[0] * k, -box[1] * k)
  if (light) { edge = true; PAINT[who](c, t, p, blink); edge = false }
  PAINT[who](c, t, p, blink)
}
/** The app's own player (moods, blinks, gaze, hair that trails), painting on a canvas. */
export function painter(who: Who, facing: 1 | -1) {
  let c: Ctx, box: number[], light = false
  const play = player('c', { facing, face: '', draw: (t, p, blink) => (paint(c, who, t, p, blink, box, light), '') })
  return {
    set: (m: NinoMood) => play.set(m),
    frame(ctx: Ctx, t: number, b: number[], l: boolean, gaze?: Gaze) { c = ctx; box = b; light = l; play.frame(t, gaze) },
    still(ctx: Ctx, m: NinoMood, b: number[], l: boolean) { paint(ctx, who, 0, MOODS[m], 0, b, l) },
  }
}
