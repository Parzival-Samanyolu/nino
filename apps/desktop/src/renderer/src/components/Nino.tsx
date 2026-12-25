import { useEffect, useId, useRef } from 'react'
import { isStill, pointer, useStill } from '../lib/motion'
import { FACE_BOX, FULL_BOX, MOODS, drawNino, ninoOutline, ninoPlayer, ninoStill, type NinoMood } from '../lib/nino'

/** Frames per second: smooth enough for a small face, and light on the battery. Asleep she needs fewer. */
const FPS = 24
const SLOW_FPS = 10

interface Props {
  size: number
  mood?: NinoMood
  /** Moves while on screen. Off, or while the app holds still, she is a still picture that changes with the mood. */
  move?: boolean
  /** Her whole head and hair without a circle: first run and the welcome page only, never the main window. */
  whole?: boolean
}

/** Nino's face in a circle. Decorative: the text beside her says what is going on. */
export function Nino({ size, mood = 'idle', move, whole }: Props) {
  if (!move && !whole) return <img className="nino" src={ninoStill(mood)} width={size} height={size} alt="" draggable={false} />
  const face = <LiveNino size={size} mood={mood} move={move} whole={whole} />
  if (!move || (mood !== 'sleepy' && mood !== 'celebrating')) return <span className={whole ? 'nino-spot whole' : 'nino-spot'}>{face}</span>
  return (
    <span className={whole ? 'nino-spot whole' : 'nino-spot'} data-mood={mood} aria-hidden>
      {face}
      {mood === 'sleepy' ? (
        <span className="nino-zs">
          <i>z</i>
          <i>z</i>
          <i>z</i>
        </span>
      ) : (
        <span className="nino-party" style={{ '--r': `${-size / 2}px` } as React.CSSProperties}>
          {Array.from({ length: 14 }, (_, i) => (
            <i key={i} style={{ '--a': `${(i * 360) / 14}deg`, '--d': 1 + ((i * 7) % 5) / 10 } as React.CSSProperties} />
          ))}
        </span>
      )}
    </span>
  )
}

function LiveNino({ size, mood = 'idle', move, whole }: Props) {
  const id = `nino${useId().replace(/\W/g, '')}`
  const svg = useRef<SVGSVGElement>(null)
  const player = useRef<ReturnType<typeof ninoPlayer>>(null)
  player.current ??= ninoPlayer(id)
  const moodRef = useRef(mood)
  moodRef.current = mood
  const still = useStill() || !move

  useEffect(() => {
    const el = svg.current
    if (!el) return
    const paint = (face: string) => void (el.innerHTML = whole ? ninoOutline(face) + face : face)
    if (still) return paint(drawNino(0, MOODS[moodRef.current], 0, id))
    let raf = 0
    let drawn = -1
    // Out of focus she still settles into a new mood, then holds it (see main.tsx).
    let posed: NinoMood | null = null
    let settled = 0
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (isStill() || now - drawn < 1000 / (moodRef.current === 'sleepy' ? SLOW_FPS : FPS)) return
      if (posed !== moodRef.current) ((posed = moodRef.current), (settled = now + 900))
      if (now > settled && document.documentElement.classList.contains('app-resting')) return
      drawn = now
      const box = el.getBoundingClientRect()
      if (!box.width) return
      // Full tilt by a third of the window away; a pointer right on her makes her look straight ahead.
      const look = (d: number, reach: number) => Math.max(-1, Math.min(1, d / reach))
      const gaze = pointer.seen ? { x: look(pointer.x - box.x - box.width / 2, innerWidth / 3), y: look(pointer.y - box.y - box.height / 2, innerHeight / 2.5) } : undefined
      player.current!.set(moodRef.current)
      paint(player.current!.frame(now / 1000, gaze))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // A still face is redrawn when the mood changes; a moving one eases to it.
  }, [still, whole, id, still ? mood : null])

  return <svg ref={svg} className={whole ? 'nino-whole' : 'nino'} viewBox={whole ? FULL_BOX : FACE_BOX} width={size} height={size} aria-hidden />
}
