// Nino, the app's mascot: a face drawn from paths and moved a little on every frame.
// The art is approved; change how she moves here, not how she looks.

export type NinoMood = 'idle' | 'thinking' | 'talking' | 'happy' | 'worried' | 'sleepy' | 'listening' | 'celebrating'

/** Where the eyes look, how far they close, brows, mouth, wind in the hair and the head's tilt. */
export interface Pose {
  gx: number
  gy: number
  squint: number
  brow: number
  worry: number
  smile: number
  talk: number
  wind: number
  tilt: number
  /** How far the hair trails behind the head, in degrees. The player works it out; still faces have none. */
  sway?: number
}

export const MOODS: Record<NinoMood, Pose> = {
  idle: { gx: 0, gy: 0, squint: 0, brow: 0, worry: 0, smile: 0, talk: 0, wind: 1, tilt: 0 },
  thinking: { gx: -5, gy: -4, squint: 0.12, brow: 2.5, worry: 0, smile: -0.25, talk: 0, wind: 0.8, tilt: -1.8 },
  talking: { gx: -6, gy: 2, squint: 0, brow: 1, worry: 0, smile: 0.35, talk: 1, wind: 1, tilt: 0.5 },
  happy: { gx: -5, gy: 1, squint: 0.3, brow: 3, worry: 0, smile: 1.1, talk: 0, wind: 1.7, tilt: 1.5 },
  // Her eyes nearly close and open again by themselves (see the player).
  sleepy: { gx: -2, gy: 5, squint: 0.8, brow: -2, worry: 0, smile: 0.15, talk: 0, wind: 0.4, tilt: -5 },
  listening: { gx: -1, gy: 0, squint: 0, brow: 4, worry: 0, smile: 0.3, talk: 0, wind: 0.7, tilt: 4.5 },
  celebrating: { gx: -3, gy: -1, squint: 0.45, brow: 4, worry: 0, smile: 1.3, talk: 0, wind: 2.4, tilt: 2 },
  worried: { gx: -7, gy: 3, squint: 0, brow: 1, worry: 1, smile: -1, talk: 0, wind: 0.5, tilt: -1 },
}

const L = {"neck": "<path d=\"M316,250 C322,290 330,330 326,372 C318,396 290,410 262,420 L300,470 L420,480 L500,398 C482,388 462,380 450,366 C438,350 434,330 433,304 L400,280Z\" fill=\"#fff\"/><path d=\"M432,304 C433,332 437,352 450,367 C464,381 486,387 512,396 L509,399.5 C484,392 460,386 447,370 C433,353 430,332 430,304Z\" fill=\"#000\"/><path d=\"M350,288 C376,298 402,305 434,306 C433,322 433,334 435,346 C408,336 376,314 350,288Z\" fill=\"#000\"/><path d=\"M352,420 C376,414 398,414 420,421 C398,417.5 376,418 352,420Z\" fill=\"#000\"/><path d=\"M446,414 C458,408 470,405 484,405 C470,407 458,410 446,414Z\" fill=\"#000\"/><path d=\"M334,352 C350,378 372,398 398,408 C370,401 346,381 334,352Z\" fill=\"#000\"/>", "top": "<path d=\"M150,600 C160,540 190,470 262,418 C300,450 350,470 392,466 C436,462 474,436 497,392 C528,398 546,418 552,452 C560,500 556,550 548,600Z\" fill=\"#000\"/><path d=\"M497,424 C485,470 483,530 492,600 C489,530 489,474 497,424Z\" fill=\"#fff\"/>", "face": "<path d=\"M398,75 C424,74 444,84 457,111 C466,134 468,165 473,185 C479,203 479,220 474,242 C468,265 461,285 453,297 C446,306 434,309 420,308 C398,305 372,298 350,288 C330,275 318,255 312,226 C310,205 325,175 340,150 C351,125 351,108 360,95 C370,83 385,79 398,75Z\" fill=\"#fff\"/>", "contour": "<path d=\"M468,148 C469.5,167 473,179 476,190 C481,206 480.5,222 476,243 C470,266 463,286 455,298 C447,308 434,311 419,309.5 C400,307 374,300 350,288 C376,297 400,303 420,304.5 C434,305 444,302 450,294 C458,282 465,263 471,241 C476,221 476.5,206 472,192 C468,180 465,168 467,158Z\" fill=\"#000\"/>", "nose": "<path d=\"M422,225.5 C425,221.5 430,221 433,223.5 C429,223 426,224 422,225.5Z\" fill=\"#000\"/><path d=\"M437,227.5 C442,225.5 445,221 445,215 C448,221 444,228 437,227.5Z\" fill=\"#000\"/><path d=\"M431,160 C425.5,169 426,178 430,186 C428.5,177 428.5,168 431,160Z\" fill=\"#000\"/>", "mouth": "<path d=\"M403,250.5 C411,254 421,250.5 428,247.5 C432,246 434,248.5 437,247.5 C441,245.5 446,247 452,246 C447,251.5 442,252.5 436,253.5 C427,255.5 415,259 403,250.5Z\" fill=\"#000\"/><path d=\"M423,266.5 C431,269 440,267 446,261.5 C444,270 437,273.5 430,272 C426.5,271 424,269 423,266.5Z\" fill=\"#000\"/>", "brows": "<path d=\"M337,170 C349,156.5 367,149.5 385,149.5 C392,149.5 397,152 400,156 C390,153.5 378,153.5 367,155 C355,157.5 346,163 337,170Z\" fill=\"#000\"/><path d=\"M434,150 C442,140.5 453,135 461,136 C466,137 468,140 469,144 C465,140.5 460,139 455,140.5 C448,143 441,146 434,150Z\" fill=\"#000\"/>", "hair": "<path d=\"M364,23 C330,15 288,22 254,46 C225,67 206,98 197,130 C192,144 180,152 158,163 C172,163 184,160 193,154 C188,174 172,187 148,195 C113,207 83,236 78,278 C76,298 79,312 86,324 C87,298 95,262 118,236 C101,264 98,293 112,316 C124,333 135,340 136,353 C134,369 116,378 94,387 C56,403 20,442 19,500 C34,466 58,441 92,427 C58,454 38,500 42,560 C52,532 74,509 106,496 C84,521 69,551 71,590 C84,557 112,537 148,527 C178,520 200,522 232,500 C276,468 316,440 327,392 C332,350 324,300 316,254 L312,226 C310,205 325,175 340,150 C351,125 351,108 360,95 C370,83 385,79 398,76 C393,58 382,37 364,23Z\" fill=\"#000\"/><path d=\"M366,23 C402,17 438,34 454,62 C475,70 485,92 485,118 C487,136 495,147 496,163 C496,179 488,191 479,199 C476,190 471,176 467.5,150 C463,130 458,112 446,90 C432,76 414,76 400,76 C396,58 384,37 366,23Z\" fill=\"#000\"/><path d=\"M469,152 C470.5,168 474,183 478,196\" fill=\"none\" stroke=\"#000\" stroke-width=\"2.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "shine": "<path d=\"M364,22 C382,38 394,58 398,77 C400,57 388,35 364,22Z\" fill=\"#fff\"/><path d=\"M272,138 C256,170 226,188 190,192 C164,195 140,202 124,217 C150,208 176,206 202,203 C238,197 262,172 272,138Z\" fill=\"#fff\"/><path d=\"M292,186 C250,212 196,208 162,235 C142,251 134,270 133,292 C145,264 168,244 200,232 C238,218 270,212 292,186Z\" fill=\"#fff\"/><path d=\"M250,312 C246,354 214,386 160,403 C110,415 66,432 30,478 C60,452 80,440 104,432 C140,424 156,422 184,411 C224,394 250,362 250,312Z\" fill=\"#fff\"/><path d=\"M376,73 C350,79 333,98 309,134 C320,125 329,115 338,108 C329,126 320,138 310,152 C334,132 347,98 376,73Z\" fill=\"#fff\"/><path d=\"M300,60 C262,74 236,100 222,134 C242,108 268,84 300,60Z\" fill=\"#fff\"/><path d=\"M456,72 C470,82 477,98 477,118 C473,100 466,86 456,72Z\" fill=\"#fff\"/><path d=\"M481,140 C489,154 489,170 482,186 C484,170 485,156 481,140Z\" fill=\"#fff\"/><path d=\"M290,420 C258,454 214,478 160,494 C216,484 262,462 290,420Z\" fill=\"#fff\"/>", "ear": "<path d=\"M283,243 C293,238 302,232 308,223 C314,236 318,250 318,263 C307,265 291,256 283,243Z\" fill=\"#fff\"/><path d=\"M297,238 C301,238 303,242 309,247 C303,247 299,244 297,238Z\" fill=\"#000\"/><circle cx=\"307\" cy=\"258\" r=\"3.6\" fill=\"#000\"/><circle cx=\"306.2\" cy=\"257.2\" r=\"1.2\" fill=\"#fff\"/>"} as const

export const clamp = (v: number) => Math.max(0, Math.min(1, v));
export const n = (v: number) => Math.round(v * 100) / 100;
export type Move = (x: number, y: number) => [number, number]
/** Moves every point of the paths in `svg`. */
export const warp = (svg: string, f: Move) =>
  svg.replace(/ d="([^"]+)"/g, (_, d: string) => {
    const moved = d.replace(/(-?[\d.]+)[ ,]+(-?[\d.]+)/g, (_m, x: string, y: string) => f(+x, +y).map(n).join(','))
    return ` d="${moved}"`
  })
export const path = (d: string) => `<path d="${d}" fill="#000"/>`;

export type Eye = typeof NEAR
export function eye(id: string, e: Eye, b: number, gx: number, gy: number): string {
  if (b > .82) return path(e.closed);
  const sq: Move = (x, y) => [x, e.base + (y - e.base) * (1 - b * .8)];
  const w = (d: string) => warp(` d="${d}"`, sq).slice(4, -1);
  const ix = e.ix + gx * e.gs, iy = e.iy + gy + b * 4;
  return `<clipPath id="${id}"><path d="${w(e.clip)}"/></clipPath><g clip-path="url(#${id})">` +
    `<circle cx="${n(ix)}" cy="${n(iy)}" r="${e.r}" fill="#000"/><circle cx="${n(ix - 4)}" cy="${n(iy - 3.3 - Math.min(0, gy) * .9 + b * 3.5)}" r="${e.hr}" fill="#fff"/></g>` +
    path(w(e.upper)) + path(e.lower) +
    warp(path(e.crease), (x, y) => [x, y + b * 5]) + e.extra.map(d => path(w(d))).join('');
}
const NEAR = {base:192, ix:381, iy:181, r:9.8, hr:2.5, gs:1,
  clip:'M350,189 C360,178 370,172 380,172 C387,174 391,179 395,185 C390,192 366,197 350,189Z',
  upper:'M341,187 C351,181 359,171 371,167 C383,164.5 391,172 396,186 C390,178.5 385,174.5 379,173.5 C369,173 361,181 353,189 C349,190.5 345,190 341,187Z',
  lower:'M353,188.5 C362,196.5 377,196.5 389,190 C378,193.5 364,193.5 353,188.5Z',
  crease:'M352,175 C363,163 382,160.5 391,171 C381,164 367,166 352,175Z',
  extra:['M350,183 C345,182 341,180 337,176.5 C343,178.5 349,179 355,178Z'],
  closed:'M338,184 C343,187 348,188 352,187.5 C364,195 382,195 396,186 C384,199.5 362,200 350,191.5 C345,191 341,188.5 338,184Z M352,178 C364,172 380,172 392,179 C380,174.5 365,174.5 352,178Z'};
const FAR = {base:180, ix:455, iy:170.5, r:9, hr:2.3, gs:.85,
  clip:'M431,180 C438,170 446,164 456,163 L469,168 C467,178 450,185 431,180Z',
  upper:'M429.5,181 C436,167 446,157 458,157.5 C465,158 469,161 472,166 L470,171 C464,165.5 457,163.5 450,165.5 C442,168.5 436,174 429.5,181Z',
  lower:'M444,181 C452,183.5 462,181 468,173 C464,183 453,186 444,181Z',
  crease:'M433,166 C440,154.5 453,151 464,155 C453,154 442,158 433,166Z',
  extra:[] as string[],
  closed:'M430,180 C442,185 458,183 471,174 C460,188.5 441,190 430,180Z M436,170 C444,163.5 455,161.5 465,163 C455,163.5 445,166 436,170Z'};

// ---------- her hair ----------

/** Where the hair meets her face and neck, top to bottom on both sides. Nothing here ever moves, so no gap can open. */
const JOIN: [number, number][] = [
  [327, 392], [332, 350], [329, 320], [324, 292], [320, 270], [316, 254], [312, 226], [313, 205], [321, 180], [331, 163], [340, 150], [348, 128], [353, 108], [360, 95], [372, 84], [385, 79], [398, 76],
  [414, 75], [431, 77], [446, 90], [456, 110], [463, 130], [467.5, 150], [471, 172], [476, 190], [479, 199],
]
/** How far a point is from that line. */
function fromJoin(x: number, y: number): number {
  let best = Infinity
  for (let i = 1; i < JOIN.length; i++) {
    const [ax, ay] = JOIN[i - 1], [bx, by] = JOIN[i]
    const u = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))
    best = Math.min(best, Math.hypot(x - ax - u * (bx - ax), y - ay - u * (by - ay)))
  }
  return best
}

/** A point of the hair: where it rests, how far from her face, and its share of the breeze and of the long hair's wind. */
interface Strand { x: number; y: number; far: number; free: number; tail: number }

/** The hair's paths taken apart once, so a frame only has to put the numbers back in. */
function strands(svg: string): { text: string[]; points: Strand[] } {
  const text: string[] = [], points: Strand[] = []
  let from = 0
  for (const d of svg.matchAll(/ d="([^"]+)"/g))
    for (const m of d[1].matchAll(/(-?[\d.]+)[ ,]+(-?[\d.]+)/g)) {
      const at = d.index + 4 + m.index, x = +m[1], y = +m[2], far = fromJoin(x, y)
      text.push(svg.slice(from, at))
      from = at + m[0].length
      const tail = Math.pow(clamp((285 - x) / 265), 1.4) * clamp((y - 110) / 170)
      const loose = clamp((far - 6) / 90)
      points.push({ x, y, far, tail, free: loose * (2 - loose) * (1 - tail) })
    }
  text.push(svg.slice(from))
  return { text, points }
}
const HAIR = strands(L.hair + L.shine)

/** Her hair at `t`: the long hair streams, the rest stirs in a light breeze that runs outwards from her face. */
function hair(t: number, p: Pose): string {
  // A still face is the drawing at 0, exactly as it was approved.
  const air = clamp(t) * Math.sqrt(p.wind) * (0.8 + 0.2 * Math.sin(t * 0.47))
  const turn = ((p.sway ?? 0) * Math.PI) / 180
  let out = HAIR.text[0]
  HAIR.points.forEach(({ x, y, far, free, tail }, i) => {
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
    // It turns a little later than the head does, and swings past before it settles.
    if (turn) {
      const k = Math.max(free, tail)
      dx -= (y - 130) * turn * k
      dy += (x - 400) * turn * k
    }
    out += n(x + dx) + ',' + n(y + dy) + HAIR.text[i + 1]
  })
  return out
}

// t in seconds, p = pose numbers, blink 0..1, id = prefix so several Ninos can share a page
const drawNino: Draw = (t, p, blink, id) => {
  const breath = Math.sin(t * 1.7);
  const talk = p.talk * clamp(.42 + .4 * Math.sin(t * 13) + .3 * Math.sin(t * 7.3 + 1));
  const lip: Move = (x, y) => { const u = (x - 428) / 25; return [x + u * p.smile * 3, y - p.smile * (u * u * 5 - 1.5)]; };
  const mouthOpen = talk > .06 ? warp(path(`M405,251.5 C416,253 430,252 437,251 C442,251.5 446,250.5 449,248.5 C449,${252 + 11 * talk} 441,${255 + 15 * talk} 431,${256 + 15 * talk} C421,${257 + 11 * talk} 411,${255 + 3 * talk} 405,251.5Z`), lip) : '';
  const parts = L.mouth.split(/(?=<path)/);
  const mouth = warp(parts[0], lip) + mouthOpen + warp(parts[1], (x, y) => { const q = lip(x, y); return [q[0], q[1] + talk * 9]; });
  const brows = warp(L.brows, (x, y) => {
    const inner = x < 420 ? (x - 337) / 63 : (469 - x) / 35;
    return [x, y - p.brow - p.worry * (inner * 8 - 3)];
  });
  const b = Math.max(blink, p.squint);
  const eyes = eye(id + 'a', NEAR, b, p.gx, p.gy) + eye(id + 'b', FAR, b, p.gx, p.gy);
  const tilt = p.tilt + .5 * Math.sin(t * .9);
  const c = Math.cos(tilt * Math.PI / 180), s = Math.sin(tilt * Math.PI / 180);
  const jaw: Move = (x, y) => [400 + (x - 400) * c - (y - 320) * s, 320 + (x - 400) * s + (y - 320) * c - breath * .6];
  const neck = L.neck.replace(/M350,288 C376,298 402,305 434,306|350,288Z/g, d => warp(` d="${d}"`, jaw).slice(4, -1));
  return `<g transform="translate(0 ${n(breath * -.9)})">${neck}${L.top}</g>` +
    `<g transform="translate(0 ${n(breath * -1.5)}) rotate(${n(tilt)} 400 320)">` +
    L.face + L.contour + L.nose + mouth + brows + eyes + hair(t, p) + L.ear + '</g>';
}

type Draw = (t: number, p: Pose, blink: number, id: string) => string

/** Someone drawn this way: Nino, or Ali (lib/ali.ts). Both have the same moods. */
export interface Character {
  draw: Draw
  /** The face only, for small round pictures (a square viewBox). */
  face: string
  /** 1 faces right, -1 faces left: the drawing is mirrored, so the gaze is too. */
  facing: 1 | -1
}

/** Which way the eyes look: -1 to 1 across and down. */
export interface Gaze {
  x: number
  y: number
}

/** Moods in which the eyes follow the pointer. In the others they look at the work, or at you. */
export const FOLLOWS: ReadonlySet<NinoMood> = new Set(['idle', 'happy'])

/** Plays one character: eases between moods, follows `gaze` and blinks now and then. `t` is in seconds. */
export function player(id: string, { draw, facing }: Character) {
  let mood: NinoMood = 'idle'
  const p: Pose = { ...MOODS.idle }
  let last: number | null = null
  let since = 0
  let next = 1.6
  let start = -9
  // The hair as a weight on a spring behind the head.
  let hang: number | null = null
  let speed = 0
  const rand = () => {
    const r = Math.sin(next * 91.7) * 9999
    return r - Math.floor(r)
  }
  return {
    set(m: NinoMood) {
      if (m === mood) return
      mood = m
      since = last ?? 0
    },
    frame(t: number, gaze?: Gaze): string {
      const dt = last == null ? 0 : Math.min(0.15, t - last)
      last = t
      const goal: Pose = { ...MOODS[mood] }
      let ease = 7
      if (gaze && FOLLOWS.has(mood)) {
        // The face is turned that way already, so the eyes have less room there.
        const x = gaze.x * facing
        goal.gx = x * (x > 0 ? 3.5 : 7)
        goal.gy = gaze.y * 4.5
        goal.tilt += x * 1.6 + gaze.y * 0.8
      }
      if (mood === 'sleepy') {
        // Nods off: the eyes sink shut, the head drops, then both come up a little.
        const nod = 0.5 - 0.5 * Math.cos((t - since) * 0.75)
        goal.squint = 0.55 + 0.45 * nod
        goal.tilt -= 3 * nod
        ease = 2
      } else if (mood === 'celebrating') goal.tilt += 3.5 * Math.sin((t - since) * 9)
      else if (mood === 'listening') goal.tilt += 0.9 * Math.sin((t - since) * 2.1)
      for (const k of Object.keys(MOODS.idle) as (keyof typeof goal)[]) p[k] = p[k]! + (goal[k]! - p[k]!) * (1 - Math.exp(-dt * ease))
      hang ??= p.tilt
      for (let left = dt; left > 0; left -= 0.02) {
        const step = Math.min(left, 0.02)
        speed += ((p.tilt - hang) * 42 - speed * 4.2) * step
        hang += speed * step
      }
      p.sway = Math.max(-5, Math.min(5, hang - p.tilt))
      if (t >= next) {
        start = t
        next = t + 2.2 + rand() * 2.6
      }
      const u = (t - start) / 0.22
      return draw(t, p, u < 1 ? Math.sin(Math.PI * u) : 0, id)
    },
  }
}

/** A white copy of the drawing, slightly larger, to put underneath: it outlines the black hair on dark backgrounds. */
export const ninoOutline = (svg: string, width = 7) =>
  svg
    .replace(/<clipPath.*?<\/clipPath>| clip-path="[^"]*"/g, '')
    .replace(/ (fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"/g, '')
    .replace(/<path/g, `<path fill="#fff" stroke="#fff" stroke-width="${width}" stroke-linejoin="round"`)
    .replace(/<circle/g, '<circle fill="none"')

export const NINO: Character = { draw: drawNino, face: '215 5 330 330', facing: 1 }
export const FULL_BOX = '0 0 600 600'

const stills = new Map<Character, Map<NinoMood, string>>()
/** A face as a picture that doesn't move, on white (a data URL). Drawn once per mood. */
export function still(who: Character, mood: NinoMood = 'idle'): string {
  const mine = stills.get(who) ?? new Map<NinoMood, string>()
  stills.set(who, mine)
  let url = mine.get(mood)
  if (!url) {
    const [x, y, w, h] = who.face.split(' ')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${who.face}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>${who.draw(0, MOODS[mood], 0, 'n')}</svg>`
    url = `data:image/svg+xml,${encodeURIComponent(svg)}`
    mine.set(mood, url)
  }
  return url
}
