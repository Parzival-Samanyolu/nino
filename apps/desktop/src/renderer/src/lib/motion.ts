import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Dress } from '@harness/core/themes'
import { wear, wears } from './wear'

// Everything that decides whether and when things move. The CSS side is motion.css.
// `data-motion` on <html> is "off" when Settings › Appearance › Animation is off or the computer
// asks for reduced motion: CSS and code both read it from there.

// Settings search is tested without a page, so nothing here may touch one on import then.
const inPage = typeof document !== 'undefined'
const root = inPage ? document.documentElement : ({ dataset: {} } as HTMLElement)

/** True while the app holds still. */
export const isStill = () => root.dataset.motion === 'off'

const reduced = inPage ? matchMedia('(prefers-reduced-motion: reduce)') : null
const watchers = new Set<() => void>()
let wanted = true
const apply = () => {
  const next = wanted && !reduced?.matches ? 'on' : 'off'
  if (root.dataset.motion === next) return
  root.dataset.motion = next
  watchers.forEach((w) => w())
}
reduced?.addEventListener('change', apply)
apply()

/** The Animation setting. The computer's reduced-motion setting wins over it. */
export function setMotion(on: boolean) {
  wanted = on
  apply()
}

const watch = (cb: () => void) => (watchers.add(cb), () => void watchers.delete(cb))
export const useStill = () => useSyncExternalStore(watch, isStill)

// ---------------------------------------------------------------- the pointer

/** Where the pointer is, for Nino's eyes and for the spot a new theme spreads from. */
export const pointer = { x: 0, y: 0, seen: false }
if (inPage) window.addEventListener('pointermove', (e) => ((pointer.x = e.clientX), (pointer.y = e.clientY), (pointer.seen = true)), { passive: true })

/** Switches the theme; the new one spreads out from the pointer. */
export function changeTheme(theme: string, dress: Dress | null = null) {
  if (wears(theme, dress)) return
  const swap = () => wear(theme, dress)
  // The first theme, and any change while the window is hidden, just appears.
  if (!root.dataset.theme || !root.hasAttribute('data-ready') || isStill() || document.visibilityState !== 'visible') return swap()
  const { x, y } = pointer.seen ? pointer : { x: innerWidth / 2, y: innerHeight / 2 }
  root.style.setProperty('--spread-x', `${x}px`)
  root.style.setProperty('--spread-y', `${y}px`)
  root.style.setProperty('--spread-r', `${Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))}px`)
  root.classList.add('theme-spreading')
  document.startViewTransition(swap).finished.finally(() => root.classList.remove('theme-spreading'))
}

// ---------------------------------------------------------------- hooks

/** The number on its way to `value`: it counts there in under half a second. Starts at `value`, or at `from`. */
export function useCount(value: number, from = value): number {
  const [shown, setShown] = useState(from)
  const now = useRef(from)
  useEffect(() => {
    const start = now.current
    if (start === value) return
    if (isStill() || root.classList.contains('app-resting')) {
      now.current = value
      return setShown(value)
    }
    let raf = 0
    let t0 = 0
    const step = (t: number) => {
      t0 ||= t
      const u = Math.min(1, (t - t0) / 420)
      now.current = u === 1 ? value : Math.round(start + (value - start) * (1 - (1 - u) ** 3))
      setShown(now.current)
      if (u < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return shown
}

/** True once `value` has changed since the component appeared, so a first render stays quiet. */
export function useChanged(value: unknown): boolean {
  const first = useRef(value)
  const changed = useRef(false)
  if (value !== first.current) changed.current = true
  return changed.current
}

// ---------------------------------------------------------------- is anyone there?

/** No key, click or pointer move for this long: you have stepped away. */
export const AWAY_MS = 3 * 60_000

let last = Date.now()
let away = false
const awayWatchers = new Set<() => void>()
const setAway = (next: boolean) => {
  if (away === next) return
  away = next
  awayWatchers.forEach((w) => w())
}
const here = () => {
  last = Date.now()
  setAway(false)
}
if (inPage) {
  for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus']) window.addEventListener(e, here, { passive: true, capture: true })
  setInterval(() => setAway(Date.now() - last > AWAY_MS), 10_000)
}

/** True while nobody has touched the app for a few minutes. */
export const useAway = () => useSyncExternalStore((cb) => (awayWatchers.add(cb), () => void awayWatchers.delete(cb)), () => away)

// ---------------------------------------------------------------- hands-free

let listening = false
const ears = new Set<() => void>()
/** Set by Hands-free while it hears you, for Nino's face elsewhere on the page. */
export function setListening(on: boolean) {
  if (listening === on) return
  listening = on
  ears.forEach((w) => w())
}
export const useListening = () => useSyncExternalStore((cb) => (ears.add(cb), () => void ears.delete(cb)), () => listening)
