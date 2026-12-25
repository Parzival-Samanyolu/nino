import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { AppState, ProjectView } from '../../../shared/ipc'
import type { LiveState } from '../App'
import { api } from '../lib/api'
import { basename, tilde } from '../lib/format'
import { useFormat, useT } from '../lib/i18n'
import { AppIcon } from './icons'
import { Notices } from './Notices'
import { ProjectTile } from './ProjectTile'
import { ProjectMenu } from './Sidebar'

interface PageProps {
  app: AppState
  live: LiveState
  onDismiss: (id: number) => void
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  onSettings: (tab: string) => void
  /** Shows the chat on screen. */
  onChat: () => void
}

/** A project: what it's about, a box to start a chat in it, its chats, and what Nino knows about it. */
export function ProjectPage({ app, project: p, live, onDismiss, onState, onError, onSettings, onChat, onGone, composer }: PageProps & { project: ProjectView; onGone: () => void; composer: ReactNode }) {
  const { t } = useT()
  const fmt = useFormat()
  const act = (x: Promise<AppState>) => void x.then(onState, onError)
  const chats = p.sessions
  const status = (id: string) => (app.awaitingSessions.includes(id) ? t(app.questions.some((q) => q.sessionId === id) ? 'bots.sidebar.hasQuestion' : 'shell.status.waiting') : app.runningSessions.includes(id) ? t('bots.sidebar.working') : '')

  const chooseFolder = async () => {
    try {
      const dir = await api.projects.pickFolder()
      if (dir) onState(await api.projects.setFolder(p.id, dir))
    } catch (e) {
      onError(e)
    }
  }

  return (
    <div className="page-scroll">
      <div className="page-drag" />
      <div className="project-page">
        <header className="project-head">
          <ProjectTile name={p.name} large />
          <div className="project-titles">
            <EditableText className="project-title" label={t('shell.project.name')} value={p.name} required onSave={(name) => act(api.projects.update(p.id, { name }))} />
            <EditableText className="project-desc" label={t('shell.project.description')} placeholder={t('shell.project.addDescription')} value={p.description} onSave={(description) => act(api.projects.update(p.id, { description }))} />
          </div>
          <ProjectMenu project={p} app={app} onState={onState} onError={onError} onRemoved={onGone} />
        </header>

        <div className="project-main">
          <Notices app={app} live={live} onDismiss={onDismiss} onSettings={onSettings} />
          {p.archived ? (
            <div className="notice" role="status">
              <span>{t('shell.project.archived')}</span>
              <button className="btn primary" onClick={() => act(api.projects.update(p.id, { archived: false }))}>
                {t('shell.project.restore')}
              </button>
            </div>
          ) : p.folderMissing ? (
            <div className="notice notice-warn" role="status">
              <span>{t('shell.project.folderMissing', { path: p.folder ?? '' })}</span>
              <button className="btn" onClick={() => void chooseFolder()}>
                {t('shell.project.change')}
              </button>
            </div>
          ) : (
            composer
          )}
          <div className="project-chats-head">
            <h2>{t('shell.rail.chats')}</h2>
            <span className="muted">{t('shell.project.chatCount', { count: chats.length })}</span>
          </div>
          {!chats.length && <p className="muted project-none">{t('shell.project.noChats')}</p>}
          <ul className="project-chats">
            {chats.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => {
                    onChat()
                    if (s.id !== app.session?.meta.id) act(api.sessions.open(s.id))
                  }}
                >
                  <AppIcon name="chats" size={22} />
                  <span className="project-chat-text">
                    <b>{s.title}</b>
                    <span className="muted ellipsis">{status(s.id) || s.preview || s.model.modelId.split('/').pop()}</span>
                  </span>
                  <span className="muted small">{fmt.ago(s.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <aside className="project-side">
          <Instructions value={p.instructions} onSave={(instructions) => act(api.projects.update(p.id, { instructions }))} />

          <Card
            title={t('shell.project.folder')}
            action={
              <button className="card-act" onClick={() => void chooseFolder()}>
                {t(p.folder ? 'shell.project.change' : 'shell.project.choose')}
              </button>
            }
          >
            {p.folder ? (
              <>
                <button className="project-folder mono" title={t('shell.project.showFolder', { path: p.folder })} disabled={p.folderMissing} onClick={() => void api.app.openPath(p.folder!)}>
                  <AppIcon name="folder" size={20} />
                  <span className="ellipsis">{tilde(p.folder, app.home)}</span>
                </button>
                <p className="muted">
                  {t(app.settings.permissions.allowOutsideWorkspace ? 'shell.project.folderOpen' : 'shell.project.folderAsks')}{' '}
                  <button className="link small" onClick={() => confirm(t('shell.project.confirmNoFolder')) && act(api.projects.setFolder(p.id, null))}>
                    {t('shell.project.noFolderAct')}
                  </button>
                </p>
              </>
            ) : (
              <p className="muted">{t('shell.project.noFolder')}</p>
            )}
          </Card>

          <Card
            title={t('shell.project.files')}
            action={
              <button className="card-act" aria-label={t('shell.project.addFiles')} title={t('shell.project.addFiles')} onClick={() => act(api.projects.pickFiles(p.id))}>
                <AppIcon name="plus" />
              </button>
            }
          >
            {!p.files.length && <p className="muted">{t('shell.project.noFiles')}</p>}
            <ul className="project-files">
              {p.files.map((f) => (
                <li key={f.name}>
                  <button className="project-file" title={f.path} onClick={() => void api.app.showItem(f.path)}>
                    <span className="project-file-icon">
                      <AppIcon name={f.kind === 'image' ? 'media' : 'file'} />
                    </span>
                    <span className="project-chat-text">
                      <span className="ellipsis">{f.name}</span>
                      <span className="muted small">
                        {t(`shell.file.${f.kind}`)}, {fmt.bytes(f.bytes)}
                      </span>
                    </span>
                  </button>
                  <button className="side-act" aria-label={t('shell.project.removeFile', { name: f.name })} title={t('common.remove')} onClick={() => confirm(t('shell.project.confirmRemoveFile', { name: f.name })) && act(api.projects.removeFile(p.id, f.name))}>
                    <AppIcon name="close" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <MemoryCard project={p} on={app.settings.memory.enabled} act={act} onSettings={() => onSettings('memory.persistent')} />
        </aside>
      </div>
    </div>
  )
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section className="card" aria-labelledby={id}>
      <div className="card-head">
        <h2 id={id}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Text that turns into a field when clicked. Enter or leaving saves, Esc puts it back. */
function EditableText({ value, label, placeholder, className, required, onSave }: { value: string; label: string; placeholder?: string; className: string; required?: boolean; onSave: (v: string) => void }) {
  const { t } = useT()
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null)
    return (
      <button className={`editable ${className} ${value ? '' : 'muted'}`} title={t('shell.project.clickToEdit')} aria-label={`${label}: ${value || placeholder || ''}. ${t('common.edit')}`} onClick={() => setDraft(value)}>
        {value || placeholder}
      </button>
    )
  const commit = () => {
    const v = draft.trim()
    setDraft(null)
    if (v !== value && (v || !required)) onSave(v)
  }
  return (
    <input
      autoFocus
      className={`editable ${className}`}
      aria-label={label}
      maxLength={className === 'project-title' ? 80 : 300}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
        else if (e.key === 'Escape') (e.stopPropagation(), setDraft(null))
      }}
    />
  )
}

function Instructions({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const { t } = useT()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Card
      title={t('shell.project.instructions')}
      action={
        draft === null && (
          <button className="card-act" onClick={() => setDraft(value)}>
            {t(value ? 'common.edit' : 'common.add')}
          </button>
        )
      }
    >
      {draft === null ? (
        <p className="muted project-instructions">{value || t('shell.project.instructionsHint')}</p>
      ) : (
        <>
          <textarea
            autoFocus
            rows={8}
            maxLength={20_000}
            aria-label={t('shell.project.instructions')}
            placeholder={t('shell.project.instructionsPlaceholder')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') (e.stopPropagation(), setDraft(null))
              else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (onSave(draft.trim()), setDraft(null))
            }}
          />
          <div className="card-actions">
            <button className="btn ghost" onClick={() => setDraft(null)}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" onClick={() => (onSave(draft.trim()), setDraft(null))}>
              {t('common.save')}
            </button>
          </div>
        </>
      )}
    </Card>
  )
}

const FACTS = 4

function MemoryCard({ project: p, on, act, onSettings }: { project: ProjectView; on: boolean; act: (x: Promise<AppState>) => void; onSettings: () => void }) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const shown = open ? p.memory : p.memory.slice(0, FACTS)
  const add = () => {
    if (draft.trim()) act(api.projects.addMemory(p.id, draft.trim()))
    setDraft('')
  }
  return (
    <Card
      title={t('shell.project.memory')}
      action={
        on && (
          <button className="card-act" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {t(open ? 'common.close' : 'shell.project.view')}
          </button>
        )
      }
    >
      {on ? (
        <p className="muted">{t('shell.project.memoryHint')}</p>
      ) : (
        <p className="muted">
          {t('shell.project.memoryOff')}{' '}
          <button className="link small" onClick={onSettings}>
            {t('bots.sidebar.settings')}
          </button>
        </p>
      )}
      <ul className="project-memory">
        {shown.map((fact) => (
          <li key={fact}>
            <span>{fact}</span>
            {open && (
              <button className="side-act" aria-label={t('shell.project.forget', { fact })} title={t('common.remove')} onClick={() => act(api.projects.removeMemory(p.id, fact))}>
                <AppIcon name="close" size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {!open && p.memory.length > FACTS && <p className="muted small">{t('shell.project.memoryMore', { count: p.memory.length - FACTS })}</p>}
      {open && on && (
        <div className="list-add">
          <input value={draft} placeholder={t('shell.project.memoryAdd')} aria-label={t('shell.project.memoryAdd')} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <button className="btn" disabled={!draft.trim()} onClick={add}>
            {t('common.add')}
          </button>
        </div>
      )}
    </Card>
  )
}

/** Every project, archived ones last. */
export function ProjectsPage({ app, live, onDismiss, onState, onError, onSettings, onProject, onNew }: Omit<PageProps, 'onChat'> & { onProject: (id: string) => void; onNew: () => void }) {
  const { t } = useT()
  const fmt = useFormat()
  const active = app.projects.filter((p) => !p.archived)
  const archived = app.projects.filter((p) => p.archived)
  const folders = new Set(app.projects.map((p) => p.folder))
  const recents = app.settings.app.recentWorkspaces.filter((w) => !folders.has(w)).slice(0, 6)
  const card = (p: ProjectView) => (
    <li key={p.id} className="projects-card">
      <button onClick={() => onProject(p.id)}>
        <ProjectTile name={p.name} />
        <span className="project-chat-text">
          <b className="ellipsis">{p.name}</b>
          <span className="muted projects-desc">{p.description || (p.folder ? tilde(p.folder, app.home) : t('shell.project.noFolderShort'))}</span>
          <span className="muted small">
            {t('shell.project.chatCount', { count: p.sessions.length })}
            {p.sessions[0] && ` · ${fmt.ago(p.sessions[0].updatedAt)}`}
          </span>
        </span>
      </button>
      <ProjectMenu project={p} app={app} onState={onState} onError={onError} />
    </li>
  )
  return (
    <div className="page-scroll">
      <div className="page-drag" />
      <div className="projects-page">
        <header className="projects-head">
          <div>
            <h1>{t('shell.rail.projects')}</h1>
            <p className="muted">{t('shell.projects.intro')}</p>
          </div>
          <button className="btn primary" onClick={onNew}>
            {t('shell.projects.new')}
          </button>
        </header>
        <Notices app={app} live={live} onDismiss={onDismiss} onSettings={onSettings} />
        {active.length ? <ul className="projects-grid">{active.map(card)}</ul> : <p className="muted">{t('shell.projects.none')}</p>}
        {recents.length > 0 && (
          <section>
            <h2>{t('bots.welcome.recent')}</h2>
            <ul className="projects-recent">
              {recents.map((w) => (
                <li key={w}>
                  <button className="link" title={w} onClick={() => api.projects.create({ folder: w }).then((r) => (onState(r.state), onProject(r.id)), onError)}>
                    {basename(w)}
                  </button>
                  <span className="muted small ellipsis">{w}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {archived.length > 0 && (
          <details className="projects-archived">
            <summary>{t('shell.projects.archived', { count: archived.length })}</summary>
            <ul className="projects-grid">{archived.map(card)}</ul>
          </details>
        )}
      </div>
    </div>
  )
}

/** Name, description, instructions and an optional code folder. */
export function NewProjectDialog({ onClose, onState, onError, onMade }: { onClose: () => void; onState: (s: AppState) => void; onError: (e: unknown) => void; onMade: (id: string) => void }) {
  const { t } = useT()
  const ids = useId()
  const dialog = useRef<HTMLFormElement>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Focus goes back where it was.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    return () => void (opener?.isConnected && opener.focus())
  }, [])
  const ready = !!(name.trim() || folder)
  const make = () => {
    if (!ready || busy) return
    setBusy(true)
    api.projects.create({ name: name.trim() || undefined, description, instructions, folder }).then(
      (r) => {
        onState(r.state)
        onMade(r.id)
        onClose()
      },
      (e) => (setBusy(false), onClose(), onError(e)),
    )
  }
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape') onClose()
    else if (e.key === 'Tab') {
      const f = [...(dialog.current?.querySelectorAll<HTMLElement>('input, textarea, button:not(:disabled)') ?? [])]
      const i = f.indexOf(document.activeElement as HTMLElement)
      if (e.shiftKey && i <= 0) (e.preventDefault(), f.at(-1)?.focus())
      else if (!e.shiftKey && i === f.length - 1) (e.preventDefault(), f[0]?.focus())
    }
  }
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog project-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}t`}
        ref={dialog}
        onKeyDown={onKey}
        onSubmit={(e) => {
          e.preventDefault()
          make()
        }}
      >
        <h2 className="dialog-title" id={`${ids}t`}>
          {t('shell.projects.new')}
        </h2>
        <label htmlFor={`${ids}n`}>{t('shell.project.name')}</label>
        <input id={`${ids}n`} autoFocus maxLength={80} value={name} placeholder={folder ? basename(folder) : t('shell.project.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        <label htmlFor={`${ids}d`}>{t('shell.project.descriptionLabel')}</label>
        <input id={`${ids}d`} maxLength={300} value={description} placeholder={t('shell.project.descriptionPlaceholder')} onChange={(e) => setDescription(e.target.value)} />
        <label htmlFor={`${ids}i`}>{t('shell.project.instructionsLabel')}</label>
        <textarea id={`${ids}i`} rows={4} maxLength={20_000} value={instructions} placeholder={t('shell.project.instructionsPlaceholder')} onChange={(e) => setInstructions(e.target.value)} />
        <div className="project-dialog-folder">
          <div>
            <div>{t('shell.project.folderLabel')}</div>
            <div className="muted small ellipsis" title={folder ?? undefined}>
              {folder ?? t('shell.project.folderHint')}
            </div>
          </div>
          <button type="button" className="btn" onClick={() => api.projects.pickFolder().then((d) => d && setFolder(d), onError)}>
            {t(folder ? 'shell.project.change' : 'shell.project.choose')}
          </button>
        </div>
        <div className="dialog-actions end">
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary" disabled={!ready || busy}>
            {t('shell.projects.create')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
