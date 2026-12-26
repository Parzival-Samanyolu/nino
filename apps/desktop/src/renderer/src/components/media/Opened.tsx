import { useEffect, useState } from 'react'
import type { MediaItem, MediaJobView } from '../../../../shared/ipc'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { useMediaWords, type Versions } from '../../lib/media'
import { ModelLogo } from '../ProviderLogo'
import { JobTile, Shot } from './Gallery'

/** One picture with what was said to make it, beside the version before it. */
export function Opened({ pic, jobs, failed, onError }: { pic: Versions; jobs: MediaJobView[]; failed: (j: MediaJobView) => React.ReactNode; onError: (e: unknown) => void }) {
  const { t } = useT()
  const words = useMediaWords()
  const [beside, setBeside] = useState<string | null>(null)
  useEffect(() => setBeside(null), [pic.now.id])
  const making = jobs[0]
  const others = pic.all.filter((i) => i.id !== pic.now.id)
  const other = others.find((i) => i.id === beside) ?? others.find((i) => i.id === pic.now.from) ?? others.at(-1)
  const nameOf = (i: MediaItem) => (pic.all.indexOf(i) === 0 ? t('media.version.first') : t('media.version', { n: pic.all.indexOf(i) + 1 }))

  const side = (i: MediaItem, now: boolean) => (
    <div className={`md-ver ${now ? 'now' : ''}`} key={i.id}>
      <div className={now ? 'user' : 'user was'}>{i.prompt}</div>
      <button className="md-shot" title={t('common.open')} onClick={() => void api.app.openPath(i.file)}>
        <Shot item={i} />
      </button>
      <div className="md-meta">
        {pic.all.length > 1 && <b>{nameOf(i)}</b>}
        <span>{words.time(i.createdAt)}</span>
        <span className="spacer" />
        {now ? (
          <span className="md-by ellipsis">
            <ModelLogo modelId={i.model} providerId="" size={16} />
            {[i.modelName ?? i.model, words.paid(i)].filter(Boolean).join(' · ')}
          </span>
        ) : (
          <button className="btn" onClick={() => void api.media.front(i.id).catch(onError)}>
            {t('media.goBack')}
          </button>
        )}
      </div>
    </div>
  )
  return (
    <div className="md-opened">
      <div className={`md-pair ${making || other ? '' : 'one'}`}>
        {making ? null : other && side(other, false)}
        {side(pic.now, true)}
        {making && (
          <div className="md-ver">
            <div className="user was">{making.prompt}</div>
            <JobTile job={making} size={undefined} failed={failed} />
          </div>
        )}
      </div>
      {pic.all.length > 2 && (
        <ul className="md-strip" aria-label={t('media.versions')}>
          {pic.all.map((i) => (
            <li key={i.id}>
              <button className={i.id === pic.now.id ? 'now' : i.id === other?.id ? 'on' : ''} aria-label={nameOf(i)} title={i.prompt} disabled={i.id === pic.now.id} onClick={() => setBeside(i.id)}>
                <Shot item={i} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
