import { useEffect, useId, useRef } from 'react'
import { FACE_BOX, FULL_BOX, MOODS, drawNino, ninoOutline, ninoPlayer, ninoStill, type NinoMood } from '../lib/nino'

const REDUCED = '(prefers-reduced-motion: reduce)'
/** Frames per second: smooth enough for a small face, and light on the battery. */
const FPS = 24

interface Props {
  size: number
  mood?: NinoMood
  /** Moves while on screen. Off, or with reduced motion, she is a still picture that changes with the mood. */
  move?: boolean
  /** Her whole head and hair without a circle, for the start screen. */
  whole?: boolean
}

/** Nino's face in a circle. Decorative: the text beside her says what is going on. */
export function Nino({ size, mood = 'idle', move, whole }: Props) {
  if (!move && !whole) return <img className="nino" src={ninoStill(mood)} width={size} height={size} alt="" draggable={false} />
  return <LiveNino size={size} mood={mood} move={move} whole={whole} />
}

function LiveNino({ size, mood = 'idle', move, whole }: Props) {
  const id = `nino${useId().replace(/\W/g, '')}`
  const svg = useRef<SVGSVGElement>(null)
  const player = useRef<ReturnType<typeof ninoPlayer>>(null)
  player.current ??= ninoPlayer(id)
  const moodRef = useRef(mood)
  moodRef.current = mood
  const paint = (face: string) => {
    if (svg.current) svg.current.innerHTML = whole ? ninoOutline(face) + face : face
  }

  useEffect(() => {
    const reduced = matchMedia(REDUCED)
    let raf = 0
    let drawn = -1
    const still = () => paint(drawNino(0, MOODS[moodRef.current], 0, id))
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      // The window isn't in use: hold still (see main.tsx).
      if (now - drawn < 1000 / FPS || (drawn >= 0 && document.documentElement.classList.contains('app-resting'))) return
      drawn = now
      player.current!.set(moodRef.current)
      paint(player.current!.frame(now / 1000))
    }
    const start = () => {
      cancelAnimationFrame(raf)
      if (move && !reduced.matches) raf = requestAnimationFrame(tick)
      else still()
    }
    start()
    reduced.addEventListener('change', start)
    return () => {
      cancelAnimationFrame(raf)
      reduced.removeEventListener('change', start)
    }
    // A still face is redrawn when the mood changes; a moving one eases to it.
  }, [move, whole, id, move ? null : mood])

  return <svg ref={svg} className={whole ? 'nino-whole' : 'nino'} viewBox={whole ? FULL_BOX : FACE_BOX} width={size} height={size} aria-hidden />
}
