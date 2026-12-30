// Color sums for themes: contrast the way WCAG counts it, and OKLCH for changing how light a color
// is without changing what color it is. Colors are #rrggbb throughout.

export const HEX = /^#[0-9a-f]{6}$/i

type Triple = [number, number, number]

const channels = (hex: string): Triple => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Triple
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `share` of `over` on top of `under`, 0 to 1. */
export function mix(under: string, over: string, share: number): string {
  const a = channels(under)
  const b = channels(over)
  return `#${a.map((v, i) => byte(v + (b[i] - v) * share)).join('')}`
}

interface Lch {
  l: number
  c: number
  h: number
}

function lab(hex: string): Triple {
  const [r, g, b] = channels(hex).map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

export function toLch(hex: string): Lch {
  const [l, a, b] = lab(hex)
  return { l, c: Math.hypot(a, b), h: (Math.atan2(b, a) * 180) / Math.PI }
}

function rgb({ l, c, h }: Lch): Triple {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S]
}

/** A color that doesn't exist on screens gives up color, never lightness or hue. */
export function fromLch(color: Lch): string {
  let { c } = color
  const fits = (v: Triple) => v.every((x) => x > -0.0005 && x < 1.0005)
  while (c > 0.001 && !fits(rgb({ ...color, c }))) c -= 0.004
  return `#${rgb({ ...color, c: Math.max(0, c) })
    .map((v) => byte(gamma(Math.min(1, Math.max(0, v)))))
    .join('')}`
}

/** How far apart two colors look; about 0.02 is the least people notice. */
export function apart(a: string, b: string): number {
  const x = lab(a)
  const y = lab(b)
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/**
 * `color`, as little lighter or darker as it takes to reach `ratio` on every one of `grounds`.
 * Goes the way that needs the smaller step; black or white when no shade of it is enough.
 */
export function legible(color: string, grounds: string[], ratio: number): string {
  const worst = (c: string) => Math.min(...grounds.map((g) => contrast(c, g)))
  if (worst(color) >= ratio) return color
  const from = toLch(color)
  for (let step = 0.01; step <= 1; step += 0.01) {
    for (const l of [from.l + step, from.l - step]) {
      if (l < 0 || l > 1) continue
      const next = fromLch({ ...from, l })
      if (worst(next) >= ratio) return next
    }
  }
  return worst('#ffffff') > worst('#000000') ? '#ffffff' : '#000000'
}
