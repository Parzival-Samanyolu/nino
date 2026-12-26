import { useEffect, useRef, useState, type ReactNode } from 'react'
import { mediaUrl } from '../../../../shared/ipc'
import { useT } from '../../lib/i18n'
import { playOnly, useMediaWords, waveOf } from '../../lib/media'
import { AppIcon } from '../icons'

/** A sound with its shape: press play, or anywhere on the shape to go there. */
export function Player({ file, seconds, name, children }: { file: string; seconds?: number; name: string; children?: ReactNode }) {
  const { t } = useT()
  const words = useMediaWords()
  const audio = useRef<HTMLAudioElement>(null)
  const [on, setOn] = useState(false)
  const [at, setAt] = useState(0)
  const [length, setLength] = useState(seconds ?? 0)
  const [bars, setBars] = useState<number[] | null>(null)
  const [broken, setBroken] = useState(false)
  const src = mediaUrl(file)
  useEffect(() => {
    let alive = true
    waveOf(file).then((w) => {
      if (!alive) return
      setBars(w.bars)
      setLength((l) => l || w.seconds)
    }, () => {})
    return () => void (alive = false)
  }, [file])
  // Smoother than the element's own few updates a second.
  useEffect(() => {
    if (!on) return
    let id = requestAnimationFrame(function tick() {
      setAt(audio.current?.currentTime ?? 0)
      id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [on])

  const toggle = () => (on ? audio.current?.pause() : audio.current && playOnly(audio.current))
  const goTo = (to: number) => {
    if (!audio.current || !length) return
    audio.current.currentTime = Math.max(0, Math.min(length, to))
    setAt(audio.current.currentTime)
  }
  if (broken) return <p className="muted small">{t('media.missing')}</p>
  return (
    <div className={`md-player ${on ? 'on' : ''}`}>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0 && setLength(e.currentTarget.duration)}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={() => (setOn(false), setAt(0))}
        onError={() => setBroken(true)}
      />
      <button className="md-play" aria-label={`${t(on ? 'media.pause' : 'media.play')}: ${name}`} onClick={toggle}>
        <AppIcon name={on ? 'pause' : 'play'} />
      </button>
      <div
        className={`md-wave ${bars ? 'in' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={t('media.position')}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(at)}
        aria-valuetext={words.clock(at)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          goTo(((e.clientX - r.left) / r.width) * length)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') (e.preventDefault(), goTo(at + (e.key === 'ArrowRight' ? 2 : -2)))
          else if (e.key === ' ' || e.key === 'Enter') (e.preventDefault(), toggle())
        }}
      >
        {(bars ?? Array<number>(74).fill(0)).map((b, i, all) => (
          <i key={i} className={length && at > 0 && i / all.length <= at / length ? 'd' : ''} style={{ height: `${Math.round(10 + 90 * b)}%` }} />
        ))}
      </div>
      <span className="md-time">
        {at > 0 && (
          <>
            <b>{words.clock(at)}</b> {length > 0 && '/ '}
          </>
        )}
        {length > 0 && words.clock(length)}
      </span>
      {children}
    </div>
  )
}
