import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MediaItem, MediaJobView } from '../../../../shared/ipc'
import { mediaUrl } from '../../../../shared/ipc'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { useMediaWords, type Versions } from '../../lib/media'
import { AppIcon } from '../icons'

const GAP = 12
const SHAPE = { square: 1, landscape: 1.5, portrait: 0.667 }

type Cell = { key: string; ratio: number; at: number } & ({ job: MediaJobView } | { pic: Versions })

const ratioOf = (i: MediaItem) => Math.max(0.5, Math.min(2.2, i.width && i.height ? i.width / i.height : i.mediaType.startsWith('video/') ? 1.6 : 1))

/** Rows that fill the width: each picture keeps its shape, and a row is as tall as its pictures allow. */
function rowsOf(cells: Cell[], width: number): { cells: Cell[]; height: number }[] {
  const target = width > 1100 ? 262 : width > 760 ? 224 : 180
  const out: { cells: Cell[]; height: number }[] = []
  let row: Cell[] = []
  const height = (r: Cell[]) => (width - GAP * (r.length - 1)) / r.reduce((n, c) => n + c.ratio, 0)
  for (const c of cells) {
    row.push(c)
    if (height(row) <= target) {
      out.push({ cells: row, height: height(row) })
      row = []
    }
  }
  if (row.length) out.push({ cells: row, height: Math.min(target, height(row)) })
  return out
}

export function Gallery({ pics, jobs, onOpen, onChange, onDownload, failed }: { pics: Versions[]; jobs: MediaJobView[]; onOpen: (v: Versions) => void; onChange?: (v: Versions) => void; onDownload: (i: MediaItem) => void; failed: (j: MediaJobView) => React.ReactNode }) {
  const words = useMediaWords()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = box.current!
    const see = new ResizeObserver(() => setWidth(el.clientWidth))
    see.observe(el)
    setWidth(el.clientWidth)
    return () => see.disconnect()
  }, [])
  const days = useMemo(() => {
    const cells: Cell[] = [
      ...jobs.map((job): Cell => ({ key: job.id, ratio: SHAPE[job.shape ?? 'landscape'], at: job.startedAt + 1e6, job })),
      ...pics.map((pic): Cell => ({ key: pic.id, ratio: ratioOf(pic.now), at: pic.at, pic })),
    ]
    const out: { day: string; cells: Cell[] }[] = []
    for (const c of cells) {
      const day = words.day('job' in c ? c.job.startedAt : c.at)
      if (out.at(-1)?.day === day) out.at(-1)!.cells.push(c)
      else out.push({ day, cells: [c] })
    }
    return out
  }, [pics, jobs, words])

  return (
    <div className="md-gallery" ref={box}>
      {width > 0 &&
        days.map((d) => (
          <section key={d.day}>
            <h2 className="md-day">{d.day}</h2>
            {rowsOf(d.cells, width).map((r) => (
              <div className="md-row" key={r.cells[0].key}>
                {r.cells.map((c) => {
                  const size = { width: Math.floor(c.ratio * r.height), height: Math.round(r.height) }
                  return 'job' in c ? <JobTile key={c.key} job={c.job} size={size} failed={failed} /> : <Tile key={c.key} pic={c.pic} size={size} onOpen={onOpen} onChange={onChange} onDownload={onDownload} />
                })}
              </div>
            ))}
          </section>
        ))}
    </div>
  )
}

function Tile({ pic, size, onOpen, onChange, onDownload }: { pic: Versions; size: { width: number; height: number }; onOpen: (v: Versions) => void; onChange?: (v: Versions) => void; onDownload: (i: MediaItem) => void }) {
  const { t } = useT()
  const words = useMediaWords()
  const i = pic.now
  const first = pic.all[0].prompt
  const video = i.mediaType.startsWith('video/')
  const narrow = size.width < 250
  return (
    <div className={`md-tile ${narrow ? 'narrow' : ''}`} style={size}>
      <button className="md-open" aria-label={first} onClick={() => onOpen(pic)}>
        <Shot item={i} />
        {video && (
          <span className="md-film" aria-hidden>
            <AppIcon name="play" size={20} />
          </span>
        )}
      </button>
      <div className="md-over">
        <p>
          <span className="ellipsis">{first}</span>
          <small className="ellipsis">{[i.modelName ?? i.model, words.paid(i)].filter(Boolean).join(' · ')}</small>
        </p>
        <button aria-label={t('media.download')} title={t('media.download')} onClick={() => onDownload(i)}>
          <AppIcon name="download" size={18} />
        </button>
        {onChange && (
          <button className="w" aria-label={t('media.change')} onClick={() => onChange(pic)}>
            <AppIcon name="pencil" size={15} />
            {!narrow && t('media.change')}
          </button>
        )}
      </div>
    </div>
  )
}

/** The picture itself, or a video's first moment. */
export function Shot({ item, controls }: { item: MediaItem; controls?: boolean }) {
  const { t } = useT()
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [item.file])
  if (broken) return <span className="md-gone muted small">{t('media.missing')}</span>
  return item.mediaType.startsWith('video/') ? (
    <video src={mediaUrl(item.file)} preload="metadata" controls={controls} muted={!controls} onError={() => setBroken(true)} />
  ) : (
    <img src={mediaUrl(item.file)} alt={controls ? item.prompt : ''} loading="lazy" onError={() => setBroken(true)} />
  )
}

export function JobTile({ job, size, failed }: { job: MediaJobView; size?: { width: number; height: number }; failed: (j: MediaJobView) => React.ReactNode }) {
  const { t } = useT()
  const on = job.state === 'running'
  return (
    <div className={`md-tile md-making ${on ? '' : 'failed'}`} style={size} role="status">
      <button className="x" aria-label={t(on ? 'common.stop' : 'media.putAway')} title={t(on ? 'common.stop' : 'media.putAway')} onClick={() => void api.media.cancel(job.id)}>
        <AppIcon name="close" size={16} />
      </button>
      <div className="in">
        {on ? (
          <>
            <p>{t(job.kind === 'video' ? 'media.making.video' : 'media.making.picture')}</p>
            <small className="ellipsis">{job.prompt}</small>
            <div className="md-bar">
              <i />
            </div>
          </>
        ) : (
          failed(job)
        )}
      </div>
    </div>
  )
}
