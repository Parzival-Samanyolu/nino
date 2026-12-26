import { useState } from 'react'
import { mediaUrl, type MediaKind } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { useMedia, useMediaWords } from '../lib/media'
import { AppIcon } from './icons'
import { Player } from './media/Clip'
import { ModelLogo } from './ProviderLogo'

export interface MediaView {
  media: 'image' | 'audio' | 'video'
  path: string
  model: string
  provider: string
  cost: number | null
  paid?: 'plan' | 'credits'
  seconds?: number
}

/** A picture, sound or video made in a chat, shown right there. */
export function MediaPreview({ view }: { view: MediaView }) {
  const { t } = useT()
  const words = useMediaWords()
  const { items } = useMedia()
  const [broken, setBroken] = useState(false)
  const src = mediaUrl(view.path)
  const name = view.path.split(/[\\/]/).pop() ?? view.path
  const known = items.find((i) => i.file === view.path)
  const facts = (
    <span className="md-by ellipsis" title={view.path}>
      <ModelLogo modelId={view.model} providerId="" size={15} />
      {[known?.modelName ?? (view.model || view.provider), words.paid(view)].filter(Boolean).join(' · ')}
    </span>
  )
  const folder = (
    <button className="icon-btn" aria-label={t('media.showInFolder')} title={t('media.showInFolder')} onClick={() => api.app.showItem(view.path)}>
      <AppIcon name="folder" size={18} />
    </button>
  )
  const save = known && (
    <button className="icon-btn" aria-label={t('media.download')} title={t('media.download')} onClick={() => void api.media.download(known.id)}>
      <AppIcon name="download" size={18} />
    </button>
  )
  if (broken) return <p className="md-inline muted small">{t('media.missing')}</p>
  if (view.media === 'audio')
    return (
      <article className="md-inline md-clip">
        <div className="md-clip-top">{facts}</div>
        <Player file={view.path} seconds={view.seconds} name={known?.prompt.slice(0, 60) ?? name}>
          {save}
          {folder}
        </Player>
      </article>
    )
  return (
    <figure className="md-inline">
      {view.media === 'image' ? (
        <button className="md-shot" onClick={() => api.app.openPath(view.path)} title={t('common.open')}>
          <img src={src} alt={known?.prompt ?? name} onError={() => setBroken(true)} />
        </button>
      ) : (
        <video controls preload="metadata" src={src} onError={() => setBroken(true)} aria-label={known?.prompt ?? name} />
      )}
      <figcaption>
        {facts}
        <span className="spacer" />
        {save}
        {folder}
      </figcaption>
    </figure>
  )
}

export const MAKING: Record<MediaKind, MessageKey> = { image: 'media.making.picture', edit: 'media.making.change', speech: 'media.making.voice', video: 'media.making.video', music: 'media.making.music', sound: 'media.making.sound' }

/** One being made in a chat. */
export function MakingInline({ kind, text, note }: { kind: MediaKind; text: string; note?: string }) {
  const { t } = useT()
  return (
    <div className="md-inline md-making" role="status">
      <p>{t(MAKING[kind])}</p>
      <small className="ellipsis" title={note}>
        {text}
      </small>
      <div className="md-bar">
        <i />
      </div>
    </div>
  )
}
