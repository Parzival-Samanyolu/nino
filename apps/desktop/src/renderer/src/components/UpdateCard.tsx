import { useEffect, useId, useRef, useState } from 'react'
import type { AppState, UpdateStatus } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useCast } from '../lib/cast'
import { useT } from '../lib/i18n'
import { isStill, pointer, useStill } from '../lib/motion'
import { MOODS, ninoOutline, player as makePlayer, type Character } from '../lib/nino'
import { AppIcon } from './icons'

/** She celebrates this long before the app goes; the line fills meanwhile and after. */
const GOODBYE_MS = 1100
/** Still here after this long: something held the restart up, so the card offers it again. */
const STUCK_MS = 15_000
const FPS = 24

/** How each of them stands behind the card's edge (the drawing is in card coordinates; see BOX). */
const STANCE: Record<Character['facing'], { x: number; scale: number }> = { 1: { x: 148, scale: 0.185 }, [-1]: { x: 142, scale: 0.2 } }
/** What the picture covers: the card's right part and the room above it. The card's edge is at 120 across the bottom. */
const BOX = { x: 118, y: -10, w: 150, h: 130 }
const EDGE = 118

const clamp = (v: number) => Math.max(0, Math.min(1, v))
const spring = (u: number) => (u <= 0 ? 0 : 1 - Math.exp(-6 * u) * Math.cos(9 * u))
const ease = (u: number) => ((u = clamp(u)), u * u * (3 - 2 * u))

/** A version that waits for a restart, or for you to fetch it. */
export const updateWaits = (u: UpdateStatus): u is Extract<UpdateStatus, { state: 'ready' | 'manual' }> => u.state === 'ready' || u.state === 'manual'

interface Props {
  app: AppState
  update: Extract<UpdateStatus, { state: 'ready' | 'manual' }>
}

/** A new version is ready: Nino, or whoever you chose, looks over the card's edge, and a press restarts into it. */
export function UpdateCard({ app, update }: Props) {
  const { t } = useT()
  const { main } = useCast()
  const [leaving, setLeaving] = useState(false)
  const still = useStill()
  const { show, move } = app.settings.appearance.nino
  useEffect(() => {
    if (!leaving) return
    const go = setTimeout(() => void api.app.installUpdate(), isStill() ? 0 : GOODBYE_MS)
    const back = setTimeout(() => setLeaving(false), STUCK_MS)
    return () => (clearTimeout(go), clearTimeout(back))
  }, [leaving])
  const press = () => (update.state === 'manual' ? void api.app.openExternal(update.url) : setLeaving(true))
  return (
    <button className={`update-card ${leaving ? 'leaving' : ''}`} title={update.version} disabled={leaving} onClick={press}>
      <span className="update-words" aria-live="polite">
        <b>{leaving ? t('shell.update.bye') : t('shell.update.ready', { name: main.name })}</b>
        <small>{leaving ? t('shell.update.restarting') : t(update.state === 'manual' ? 'shell.update.download' : 'shell.update.restart')}</small>
      </span>
      {show && <Peek key={main.id} who={main.who} leaving={leaving} move={move && !still} />}
      <span className="update-line" />
    </button>
  )
}

/** The face behind the edge: rises, looks at the pointer, and hops with joy when it's time to go. */
function Peek({ who, leaving, move }: { who: Character; leaving: boolean; move: boolean }) {
  const id = `up${useId().replace(/\W/g, '')}`
  const body = useRef<SVGGElement>(null)
  const party = useRef<SVGGElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const left = useRef(0)
  const { x, scale } = STANCE[who.facing]
  const at = (rise: number, hop = 0) => `translate(${x} ${EDGE - scale * 438 + (1 - rise) * 88 + hop}) scale(${scale})`

  useEffect(() => {
    left.current = leaving ? performance.now() : 0
  }, [leaving])

  useEffect(() => {
    const el = body.current!
    const paint = (face: string) => void (el.innerHTML = `<g class="update-edge">${ninoOutline(face, 13)}</g>${face}`)
    if (!move) {
      el.setAttribute('transform', at(1))
      return paint(who.draw(0, MOODS.happy, 0, id))
    }
    const play = makePlayer(id, who)
    let raf = 0
    let start = 0
    let drawn = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      start ||= now
      const t = (now - start) / 1000
      if (now - drawn < 1000 / FPS || (t > 3 && !left.current && document.documentElement.classList.contains('app-resting'))) return
      drawn = now
      const gone = left.current ? (now - left.current) / 1000 : 0
      play.set(gone ? 'celebrating' : t > 1.6 ? 'happy' : 'idle')
      const box = svg.current!.getBoundingClientRect()
      const look = (d: number, reach: number) => Math.max(-1, Math.min(1, d / reach))
      paint(play.frame(now / 1000, pointer.seen ? { x: look(pointer.x - box.x - box.width / 2, innerWidth / 3), y: look(pointer.y - box.y - box.height / 2, innerHeight / 2.5) } : undefined))
      el.setAttribute('transform', at(spring((t - 0.35) / 1), gone ? -6 * Math.abs(Math.sin(gone * 7)) * Math.exp(-gone * 0.5) : 0))
      party.current!.innerHTML = gone ? sparks(gone) : ''
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [move, who, id])

  return (
    <svg ref={svg} className="update-peek" viewBox={`${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}`} width={BOX.w} height={BOX.h} aria-hidden>
      <clipPath id={`${id}k`}>
        <path d={`M0,-60 H400 V${EDGE} H0Z`} />
      </clipPath>
      <g ref={party} className="update-party" />
      <g clipPath={`url(#${id}k)`}>
        <g ref={body} transform={at(move ? 0 : 1)} />
      </g>
    </svg>
  )
}

/** Short lines that fly out above the head, once. */
function sparks(u: number): string {
  const fade = clamp(1 - (u - 0.25) / 0.6)
  if (!fade) return ''
  return Array.from({ length: 14 }, (_, i) => {
    const a = Math.PI * (1.12 + (0.72 * (i + 0.5)) / 14)
    const d = 30 + ease(u / 0.6) * (34 + ((i * 7) % 5) * 4)
    const p = (r: number) => [208 + Math.cos(a) * r, 82 + Math.sin(a) * r * 0.9].map((v) => v.toFixed(1))
    const [[x1, y1], [x2, y2]] = [p(d), p(d + 7 * fade)]
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" opacity="${fade.toFixed(2)}"/>`
  }).join('')
}

/** Versions whose card has shown itself beside the rail in this run: it does that once. */
const shown = new Set<string>()
const GLANCE_MS = 9000

/** Where there is no sidebar (the main chat): a mark in the rail with the card beside it, which looks out by itself once. */
export function UpdateMark({ app, update }: Props) {
  const { t } = useT()
  const { main } = useCast()
  const version = update.version ?? ''
  const [open, setOpen] = useState(() => !shown.has(version))
  const spot = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => !spot.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
      mark.current?.focus()
    }
    window.addEventListener('pointerdown', out, true)
    window.addEventListener('keydown', key, true)
    return () => (window.removeEventListener('pointerdown', out, true), window.removeEventListener('keydown', key, true))
  }, [open])
  useEffect(() => {
    if (shown.has(version)) return
    setOpen(true)
    // Stays while the pointer is on it, and goes by itself otherwise.
    const timer = setInterval(() => {
      shown.add(version)
      if (spot.current?.matches(':hover') || spot.current?.querySelector('.leaving')) return
      clearInterval(timer)
      setOpen(false)
    }, GLANCE_MS)
    return () => clearInterval(timer)
  }, [version])
  const label = t('shell.update.ready', { name: main.name })
  return (
    <div ref={spot} className="update-mark">
      <button ref={mark} className="rail-item" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        <span className="rail-tile">
          <AppIcon name="download" size={22} />
          <span className="rail-dot" />
        </span>
      </button>
      {open && (
        <div className="update-pop">
          <UpdateCard app={app} update={update} />
        </div>
      )}
    </div>
  )
}
