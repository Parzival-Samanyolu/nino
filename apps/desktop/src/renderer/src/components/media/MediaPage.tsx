import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, MediaItem, MediaJobView, MediaKind, MediaQuality, MediaShape, MediaVoice, Settings } from '../../../../shared/ipc'
import { mediaUrl } from '../../../../shared/ipc'
import type { MessageKey } from '../../../../shared/i18n/catalog'
import { api } from '../../lib/api'
import { attachToComposer } from '../../lib/attach'
import { errorText } from '../../lib/errors'
import { useT } from '../../lib/i18n'
import { AREA_KINDS, areaOf, usedFor, useMedia, useMediaOptions, useMediaWords, versionsOf, type MediaArea, type Versions } from '../../lib/media'
import { fold } from '../../lib/text'
import { AppIcon } from '../icons'
import { Menu } from '../Menu'
import { ModelLogo, ProviderLogo } from '../ProviderLogo'
import { Player } from './Clip'
import { connect, ConnectCards } from './Connect'
import { Gallery } from './Gallery'
import { MediaPicker } from './MediaPicker'
import { Opened } from './Opened'
import { Voices } from './Voices'

interface Props {
  app: AppState
  area: MediaArea
  /** Only what belongs to this project. */
  project: string | null
  onArea: (a: MediaArea) => void
  onProject: (id: string | null) => void
  onState: (s: AppState) => void
  /** Back to the chat, for "Use in chat". */
  onChat: () => void
  onSettings: (page: string) => void
  onError: (e: unknown) => void
}

interface Draft {
  text: string
  style: string | null
  shape: MediaShape | null
  count: number
  quality: MediaQuality | null
  clear: boolean
  seconds: number | null
  kind: MediaKind
  images: { path: string; name: string }[]
}
const empty = (a: MediaArea): Draft => ({ text: '', style: null, shape: null, count: 1, quality: null, clear: false, seconds: null, kind: AREA_KINDS[a][0], images: [] })
/** What was being written, kept while other pages are looked at. */
const drafts: Partial<Record<MediaArea, Draft>> = {}

const HINT: Record<MediaKind, MessageKey> = { image: 'media.hint.image', edit: 'media.hint.edit', speech: 'media.hint.speech', video: 'media.hint.video', music: 'media.hint.music', sound: 'media.hint.sound' }
const IDEAS: MessageKey[] = ['media.idea.warmer', 'media.idea.darker', 'media.idea.background', 'media.idea.closer']

export function MediaPage({ app, area, project, onArea, onProject, onState, onChat, onSettings, onError }: Props) {
  const { t } = useT()
  const words = useMediaWords()
  const { items, jobs, ready } = useMedia()
  const options = useMediaOptions(onError)
  const [openId, setOpenId] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [voicesOpen, setVoicesOpen] = useState(true)
  const [draft, setDraftState] = useState<Draft>(() => drafts[area] ?? empty(area))
  const box = useRef<HTMLTextAreaElement>(null)
  const setDraft = (patch: Partial<Draft>) =>
    setDraftState((d) => {
      const next = { ...d, ...patch }
      drafts[area] = next
      return next
    })
  useEffect(() => {
    setDraftState(drafts[area] ?? empty(area))
    setOpenId(null)
    setQuery(null)
    setNote(null)
  }, [area])
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [draft.text, area])
  useEffect(() => {
    if (!note) return
    const id = setTimeout(() => setNote(null), 6000)
    return () => clearTimeout(id)
  }, [note])

  const here = (x: { kind: MediaKind; project?: string }) => AREA_KINDS[area].includes(x.kind) && (!project || x.project === project)
  const shown = useMemo(() => {
    const terms = fold(query ?? '').split(/\s+/).filter(Boolean)
    return items.filter((i) => here(i) && terms.every((x) => fold(`${i.prompt} ${i.voice ?? ''}`).includes(x)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query, area, project])
  const pics = useMemo(() => (area === 'pictures' || area === 'video' ? versionsOf(shown) : []), [shown, area])
  const running = jobs.filter(here)
  const opened = openId ? versionsOf(items.filter((i) => AREA_KINDS[area].includes(i.kind))).find((p) => p.all.some((i) => i.id === openId)) : undefined
  const changing = area === 'pictures' ? opened : undefined

  // ---------- the message box ----------
  const kind: MediaKind = area === 'pictures' && (changing || draft.images.length) ? 'edit' : draft.kind
  const used = usedFor(options, kind)
  const quality = draft.quality ?? options?.defaults.quality ?? 'medium'
  const seconds = draft.seconds ?? options?.defaults.videoSeconds ?? 8
  const priced = typeof used?.model.price?.usd === 'object'
  const shape: MediaShape | null = area === 'video' ? (draft.shape === 'portrait' ? 'portrait' : 'landscape') : (draft.shape ?? (kind === 'edit' ? null : 'landscape'))
  const count = kind === 'image' ? draft.count : 1
  const can = !!used && !used.source.signedOut && !!draft.text.trim()
  const write = (text: string) => (setDraft({ text }), requestAnimationFrame(() => box.current?.focus()))

  const send = () => {
    if (!can) return
    const req = {
      kind,
      prompt: draft.text,
      count,
      ...(shape && { shape }),
      quality,
      transparent: kind === 'image' && draft.clear && used.source.provider === 'openai',
      ...(draft.style?.trim() && { style: draft.style }),
      ...(area === 'video' ? { seconds } : draft.seconds && { seconds: draft.seconds }),
      ...(changing && { from: changing.now.id }),
      ...(draft.images.length && { images: draft.images.map((i) => i.path) }),
      ...((project ?? changing?.now.project) && { project: (project ?? changing?.now.project)! }),
    }
    const was = draft
    setDraft({ text: '', images: [] })
    api.media.create(req).catch((e) => (setDraft({ text: was.text, images: was.images }), onError(e)))
  }

  const saveMedia = (patch: (m: Settings['media']) => Settings['media']) => void api.settings.set({ ...app.settings, media: patch(app.settings.media) }).then(onState, onError)
  const pickModel = (k: MediaKind, providerId: string, modelId: string) => {
    saveMedia((m) => ({ ...m, [k]: { providerId, modelId }, ...(k === 'image' && { edit: null }) }))
    if (areaOf(k) !== area) onArea(areaOf(k))
    else setDraft({ kind: k })
  }
  const pickVoice = (providerId: string, modelId: string, v: MediaVoice) => saveMedia((m) => ({ ...m, speech: { providerId, modelId }, voices: { ...m.voices, [providerId]: { id: v.id, name: v.name } } }))

  // ---------- what a result can do ----------
  const download = (i: MediaItem) => void api.media.download(i.id).catch(onError)
  const toProject = (i: MediaItem) => void api.media.saveToProject(i.id).then((p) => setNote(t('media.saved', { path: p })), (e) => setNote(errorText(e)))
  const useInChat = (i: MediaItem) => {
    attachToComposer({ name: i.file.split(/[\\/]/).pop() ?? 'image.png', path: i.file })
    onChat()
  }
  const remove = (all: MediaItem[]) => {
    if (!confirm(all.length > 1 ? t('media.confirmDeleteAll', { count: all.length }) : t('media.confirmDelete'))) return
    setOpenId(null)
    void (async () => {
      for (const i of all) await api.media.remove(i.id)
    })().catch(onError)
  }
  const more = (i: MediaItem, all: MediaItem[] = [i]) => [
    { id: 'open', icon: 'eye' as const, label: t('common.open'), onSelect: () => void api.app.openPath(i.file) },
    { id: 'folder', icon: 'folder' as const, label: t('media.showInFolder'), onSelect: () => void api.app.showItem(i.file) },
    i.kind === 'speech' || i.kind === 'music' || i.kind === 'sound' ? { id: 'again', icon: 'pencil' as const, label: t('media.useText'), onSelect: () => (setDraft({ kind: i.kind }), write(i.prompt)) } : null,
    i.mediaType.startsWith('image/') && !!options?.use.video && {
      id: 'animate',
      icon: 'video' as const,
      label: t('media.animate'),
      onSelect: () => {
        drafts.video = { ...(drafts.video ?? empty('video')), images: [{ path: i.file, name: i.file.split(/[\\/]/).pop() ?? '' }] }
        onArea('video')
      },
    },
    !!app.workspace && (i.kind === 'speech' || i.kind === 'music' || i.kind === 'sound') && { id: 'project', icon: 'projects' as const, label: t('media.saveToProject'), onSelect: () => toProject(i) },
    { id: 'delete', icon: 'close' as const, label: t('common.delete'), danger: true, onSelect: () => remove(all) },
  ]

  const failed = (j: MediaJobView) => {
    const plan = j.code === 'limit' && j.provider === 'antigravity'
    const out = j.code === 'signIn'
    return (
      <>
        <p>{plan ? t('media.limit.plan') : out ? t('media.signedOut') : t('media.failed')}</p>
        <small className="md-why">{plan ? (j.reset ? t('media.limit.back', { time: words.wait(j.reset) }) : '') : out ? j.providerName : j.error}</small>
        <div className="md-acts">
          {j.code === 'limit' ? (
            <button className="btn" onClick={() => setPicker(true)}>
              {t('media.otherModel')}
            </button>
          ) : out ? (
            <button className="btn" onClick={() => connect(j.provider === 'elevenlabs' ? 'elevenlabs' : 'antigravity', onSettings, onError)}>
              {t('media.signIn')}
            </button>
          ) : null}
          <button className="btn" onClick={() => (void api.media.cancel(j.id), write(j.prompt))}>
            {t('media.edit')}
          </button>
        </div>
      </>
    )
  }

  const projectName = project ? app.projects.find((p) => p.id === project)?.name : undefined
  const nothing = !!options && ready && !AREA_KINDS[area].some((k) => options.use[k])
  const split = area === 'voice' && !nothing && !!options
  const versionNo = changing ? changing.all.indexOf(changing.now) + 1 : 0

  const composer = (
    <div className="md-foot">
      {note && (
        <p className="md-note small" role="status">
          {note}
        </p>
      )}
      {changing && !draft.text && (
        <div className="md-ideas">
          {IDEAS.map((k) => (
            <button key={k} className="fchip" onClick={() => write(t(k))}>
              {t(k)}
            </button>
          ))}
          <button className="fchip" onClick={() => (setDraft({ shape: 'square' }), write(t('media.idea.square')))}>
            {t('media.idea.square')}
          </button>
        </div>
      )}
      <div className="composer">
        <div className="composer-box">
          {(changing || draft.images.length > 0) && (
            <ul className="attachments">
              {changing && (
                <li className="attachment">
                  <img src={mediaUrl(changing.now.file)} alt="" />
                  <span className="attachment-name">{changing.all.length > 1 ? t('media.changingVersion', { n: versionNo }) : t('media.changing')}</span>
                  <button className="attachment-del" aria-label={t('media.stopChanging')} onClick={() => setOpenId(null)}>
                    ×
                  </button>
                </li>
              )}
              {draft.images.map((i) => (
                <li key={i.path} className="attachment" title={i.path}>
                  <img src={mediaUrl(i.path)} alt="" />
                  <span className="attachment-name">{i.name}</span>
                  <button className="attachment-del" aria-label={t('chat.composer.remove', { name: i.name })} onClick={() => setDraft({ images: draft.images.filter((x) => x.path !== i.path) })}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {area === 'voice' && draft.style != null && (
            <label className="md-style">
              <span>{t('media.style')}</span>
              <input autoFocus value={draft.style} maxLength={600} placeholder={t('media.styleHint')} onChange={(e) => setDraft({ style: e.target.value })} />
              <button aria-label={t('common.remove')} onClick={() => setDraft({ style: null })}>
                <AppIcon name="close" size={14} />
              </button>
            </label>
          )}
          <textarea
            ref={box}
            value={draft.text}
            rows={1}
            maxLength={4000}
            aria-label={t(HINT[kind])}
            placeholder={t(HINT[kind])}
            onChange={(e) => setDraft({ text: e.target.value })}
            onKeyDown={(e) => {
              const enter = app.settings.appearance.sendWithEnter
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && (enter ? !e.shiftKey : e.metaKey || e.ctrlKey)) (e.preventDefault(), send())
            }}
          />
          <div className="composer-bar">
            <div className="composer-tools">
              {area !== 'audio' && (
                <Menu
                  side="up"
                  label={t('shell.composer.add')}
                  className="composer-plus"
                  items={[
                    area !== 'voice' && {
                      id: 'image',
                      icon: 'media',
                      label: t(area === 'video' ? 'media.startImage' : 'media.addImage'),
                      disabled: draft.images.length >= (area === 'video' ? 1 : changing ? 3 : 4),
                      onSelect: () => void api.media.pickImages().then((got) => setDraft({ images: [...draft.images, ...got.filter((g) => !draft.images.some((x) => x.path === g.path))].slice(0, area === 'video' ? 1 : changing ? 3 : 4) }), onError),
                    },
                    area === 'voice' && { id: 'style', icon: 'speech', label: t('media.style'), onSelect: () => setDraft({ style: draft.style ?? '' }) },
                    kind === 'image' && used?.source.provider === 'openai' && { id: 'clear', icon: 'media', kind: 'check', checked: draft.clear, label: t('media.transparent'), onSelect: () => setDraft({ clear: !draft.clear }) },
                  ]}
                >
                  <AppIcon name="plus" />
                </Menu>
              )}
              <button className="chip model-chip" onClick={() => setPicker(true)} title={used ? `${used.source.name} · ${used.model.id}` : undefined}>
                <span key={used ? `${used.source.id}:${used.model.id}:${kind}` : ''} className="model-chip-in">
                  {used && used.source.provider === 'openrouter' && <ProviderLogo id="openrouter" size={17} />}
                  {used && <ModelLogo modelId={used.model.id} providerId={used.source.provider} size={17} />}
                  <span className="model-chip-name">{used?.model.name ?? t('chat.composer.pickModel')}</span>
                </span>
                <AppIcon name="down" size={14} />
              </button>
              {area === 'audio' && (
                <Menu named side="up" label={t('media.makes')} className="chip" items={AREA_KINDS.audio.map((k) => ({ id: k, kind: 'radio' as const, checked: kind === k, label: t(`media.makes.${k}`), onSelect: () => setDraft({ kind: k }) }))}>
                  {t(`media.makes.${kind}`)}
                  <AppIcon name="down" size={14} />
                </Menu>
              )}
              {(area === 'pictures' || area === 'video') && (
                <Menu
                  named
                  side="up"
                  label={t('media.shape')}
                  className="chip"
                  items={([...(kind === 'edit' ? [null] : []), 'landscape', ...(area === 'video' ? [] : ['square']), 'portrait'] as (MediaShape | null)[]).map((s) => ({ id: s ?? 'same', kind: 'radio' as const, checked: shape === s, label: t(s ? `media.shape.${s}` : 'media.shape.same'), onSelect: () => setDraft({ shape: s }) }))}
                >
                  <span className={`md-shape ${shape ?? 'same'}`} aria-hidden />
                  {t(shape ? `media.shape.${shape}` : 'media.shape.same')}
                  <AppIcon name="down" size={14} />
                </Menu>
              )}
              {priced && (
                <Menu named side="up" label={t('media.quality')} className="chip" items={(['low', 'medium', 'high'] as const).map((x) => ({ id: x, kind: 'radio' as const, checked: quality === x, label: t(`media.quality.${x}`), hint: used ? words.unit(used.source, used.model, x) : undefined, onSelect: () => setDraft({ quality: x }) }))}>
                  {t(`media.quality.${quality}`)}
                  <AppIcon name="down" size={14} />
                </Menu>
              )}
              {kind === 'image' && (
                <Menu named side="up" label={t('media.count')} className="chip" items={[1, 2, 3, 4].map((n) => ({ id: String(n), kind: 'radio' as const, checked: draft.count === n, label: t('media.countN', { count: n }), onSelect: () => setDraft({ count: n }) }))}>
                  {t('media.countN', { count })}
                  <AppIcon name="down" size={14} />
                </Menu>
              )}
              {area === 'video' && !!used?.model.seconds?.length && (
                <Menu named side="up" label={t('media.seconds')} className="chip" items={used.model.seconds.map((n) => ({ id: String(n), kind: 'radio' as const, checked: seconds === n, label: t('media.secondsN', { count: n }), onSelect: () => setDraft({ seconds: n }) }))}>
                  {t('media.secondsN', { count: used.model.seconds.reduce((best, s) => (Math.abs(s - seconds) < Math.abs(best - seconds) ? s : best)) })}
                  <AppIcon name="down" size={14} />
                </Menu>
              )}
              {area === 'audio' && (
                <Menu named side="up" label={t('media.seconds')} className="chip" items={[null, ...(kind === 'music' ? [15, 30, 60, 120] : [2, 5, 10, 20])].map((n) => ({ id: String(n), kind: 'radio' as const, checked: draft.seconds === n, label: n ? t('media.secondsN', { count: n }) : t('media.seconds.auto'), onSelect: () => setDraft({ seconds: n }) }))}>
                  {draft.seconds ? t('media.secondsN', { count: draft.seconds }) : t('media.seconds.auto')}
                  <AppIcon name="down" size={14} />
                </Menu>
              )}
              {area === 'voice' && used && (
                <button className={`chip md-voice-chip`} aria-pressed={voicesOpen} onClick={() => setVoicesOpen(!voicesOpen)}>
                  <AppIcon name="speech" size={16} />
                  {options?.voice?.name ?? used.model.voices?.[0] ?? t('media.voice.default')}
                </button>
              )}
            </div>
            {used && <span className={`md-cost ${used.source.signedOut ? 'danger' : ''}`}>{used.source.signedOut ? t('media.signedOut') : words.cost(used.source, used.model, { kind, text: draft.text, quality, count, seconds })}</span>}
            <button className="send" disabled={!can} onClick={send} aria-label={t('media.create')} title={t('media.create')}>
              <span className="send-icon">
                <AppIcon name="send" size={22} />
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <section className="md" aria-labelledby="md-title">
      <header className="md-head">
        {opened && (
          <button className="icon-btn" aria-label={t('common.back')} title={t('common.back')} onClick={() => setOpenId(null)}>
            <AppIcon name="left" />
          </button>
        )}
        <h1 id="md-title" className="ellipsis">
          {opened ? opened.all[0].prompt : t(`media.area.${area}`)}
        </h1>
        {projectName && !opened && (
          <button className="fchip on" onClick={() => onProject(null)} aria-label={t('media.allProjects')} title={t('media.allProjects')}>
            {projectName}
            <AppIcon name="close" size={12} />
          </button>
        )}
        <span className="spacer" />
        {opened ? (
          <>
            {opened.now.mediaType.startsWith('image/') && (
              <button className="btn" onClick={() => useInChat(opened.now)}>
                {t('media.useInChat')}
              </button>
            )}
            {app.workspace && (
              <button className="btn" onClick={() => toProject(opened.now)}>
                {t('media.saveToProject')}
              </button>
            )}
            <button className="icon-btn" aria-label={t('media.download')} title={t('media.download')} onClick={() => download(opened.now)}>
              <AppIcon name="download" />
            </button>
            <Menu align="end" label={t('media.more')} className="icon-btn" items={more(opened.now, opened.all)}>
              <AppIcon name="more" />
            </Menu>
          </>
        ) : query != null ? (
          <div className="side-search md-search">
            <AppIcon name="search" size={18} />
            <input autoFocus value={query} placeholder={t('media.search')} aria-label={t('media.search')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setQuery(null))} />
            <button className="side-clear" aria-label={t('common.close')} onClick={() => setQuery(null)}>
              <AppIcon name="close" size={14} />
            </button>
          </div>
        ) : (
          items.some(here) && (
            <button className="icon-btn" aria-label={t('media.search')} title={t('media.search')} onClick={() => setQuery('')}>
              <AppIcon name="search" />
            </button>
          )
        )}
      </header>

      <div className={`md-body ${split && voicesOpen ? 'split' : ''}`}>
        <div className="md-main">
          <div className="md-scroll" key={`${area}:${opened?.id ?? ''}`}>
            {opened && area === 'pictures' ? (
              <Opened pic={opened} jobs={jobs.filter((j) => j.root === opened.id)} failed={failed} onError={onError} />
            ) : opened ? (
              <Film pic={opened} />
            ) : nothing && !shown.length && !running.length ? (
              <ConnectCards area={area} options={options} onSettings={onSettings} onError={onError} />
            ) : area === 'pictures' || area === 'video' ? (
              <Gallery pics={pics} jobs={running} failed={failed} onDownload={download} onOpen={(v) => setOpenId(v.id)} onChange={area === 'pictures' ? (v) => (setOpenId(v.id), requestAnimationFrame(() => box.current?.focus())) : undefined} />
            ) : (
              <Clips items={shown} jobs={running} failed={failed} onDownload={download} more={more} />
            )}
            {query && !shown.length && <p className="muted md-none">{t('media.noMatch', { query })}</p>}
          </div>
          {!(nothing && !shown.length) && composer}
        </div>
        {split && voicesOpen && <Voices options={options} items={items} onPick={pickVoice} />}
      </div>
      {picker && options && <MediaPicker options={options} area={area} onPick={pickModel} onConnect={(p) => connect(p, onSettings, onError)} onClose={() => setPicker(false)} />}
    </section>
  )
}

/** One video, playing. */
function Film({ pic }: { pic: Versions }) {
  const words = useMediaWords()
  const i = pic.now
  return (
    <div className="md-opened">
      <div className="md-pair one">
        <div className="md-ver now">
          <div className="user">{i.prompt}</div>
          <video className="md-film-shot" src={mediaUrl(i.file)} controls autoPlay />
          <div className="md-meta">
            <span>{words.time(i.createdAt)}</span>
            <span className="spacer" />
            <span className="md-by ellipsis">
              <ModelLogo modelId={i.model} providerId="" size={16} />
              {[i.modelName ?? i.model, words.paid(i)].filter(Boolean).join(' · ')}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

/** What was said, played and heard, by day. */
function Clips({ items, jobs, failed, onDownload, more }: { items: MediaItem[]; jobs: MediaJobView[]; failed: (j: MediaJobView) => React.ReactNode; onDownload: (i: MediaItem) => void; more: (i: MediaItem) => React.ComponentProps<typeof Menu>['items'] }) {
  const { t } = useT()
  const words = useMediaWords()
  const all = [...jobs.map((job) => ({ job, item: null, at: job.startedAt })), ...items.map((item) => ({ job: null, item, at: item.createdAt }))]
  let day = ''
  return (
    <div className="md-clips">
      {all.map(({ job, item, at }) => {
        const d = words.day(at)
        const head = d !== day && <h2 className="md-day">{(day = d)}</h2>
        return (
          <div key={job?.id ?? item!.id}>
            {head}
            {job ? (
              <article className={`md-clip md-making ${job.state === 'failed' ? 'failed' : ''}`} role="status">
                <button className="x" aria-label={t(job.state === 'running' ? 'common.stop' : 'media.putAway')} onClick={() => void api.media.cancel(job.id)}>
                  <AppIcon name="close" size={16} />
                </button>
                {job.state === 'failed' ? (
                  failed(job)
                ) : (
                  <>
                    <div className="md-clip-top">
                      <b>{t(job.kind === 'speech' ? 'media.making.voice' : job.kind === 'music' ? 'media.making.music' : 'media.making.sound')}</b>
                      <span className="ellipsis">{job.modelName}</span>
                    </div>
                    <p>{job.prompt}</p>
                    <div className="md-bar">
                      <i />
                    </div>
                  </>
                )}
              </article>
            ) : (
              <article className="md-clip">
                <div className="md-clip-top">
                  <b>{item!.kind === 'speech' ? (item!.voice ?? t('media.makes.speech')) : t(`media.makes.${item!.kind}`)}</b>
                  <ModelLogo modelId={item!.model} providerId="" size={15} />
                  <span className="ellipsis">{[item!.modelName ?? item!.model, words.paid(item!)].filter(Boolean).join(' · ')}</span>
                  <span className="spacer" />
                  <span>{words.time(item!.createdAt)}</span>
                </div>
                <p>{item!.prompt}</p>
                <Player file={item!.file} seconds={item!.seconds} name={item!.prompt.slice(0, 60)}>
                  <button className="icon-btn" aria-label={t('media.download')} title={t('media.download')} onClick={() => onDownload(item!)}>
                    <AppIcon name="download" size={19} />
                  </button>
                  <Menu align="end" side="up" label={t('media.more')} className="icon-btn" items={more(item!)}>
                    <AppIcon name="more" size={19} />
                  </Menu>
                </Player>
              </article>
            )}
          </div>
        )
      })}
    </div>
  )
}
