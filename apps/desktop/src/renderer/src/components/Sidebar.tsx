import { useEffect, useMemo, useState } from 'react'
import type { AppState, ProjectView, SessionMeta, UpdateStatus } from '../../../shared/ipc'
import { MEDIA_KINDS, type MediaKind } from '@harness/core/media'
import { EDITION } from '../../../shared/edition'
import { api } from '../lib/api'
import { useFormat, useT } from '../lib/i18n'
import { fold } from '../lib/text'
import { AutomationsPanel } from './AutomationsPanel'
import { BotsPanel } from './BotsPanel'
import { Fold } from './Fold'
import { useChanged } from '../lib/motion'
import { AppIcon, type AppIconName } from './icons'
import { Menu } from './Menu'
import { ProjectTile } from './ProjectTile'
import type { Area } from './Rail'
import { UpdateButton } from './StatusBar'

interface Props {
  app: AppState
  area: Area
  onState: (s: AppState) => void
  onError: (e: unknown) => void
  /** Opens Settings at the Automations group. */
  onAutomations: () => void
  /** Shows the chat on screen in the main area. */
  onChat: () => void
  /** The project whose page is open, if one is. */
  projectPage: string | null
  onProject: (id: string) => void
  onNewProject: () => void
  /** Opens the bot dialog: a bot's id to edit it, nothing for a new one. */
  onEditBot: (id?: string) => void
  /** Opens the lobby dialog: a lobby's id to edit it, nothing for a new one. */
  onEditLobby: (id?: string) => void
  media: MediaKind | null
  onMedia: (kind: MediaKind) => void
  update: UpdateStatus
}

const MEDIA_ICON: Record<MediaKind, AppIconName> = { image: 'media', edit: 'pencil', speech: 'speech', video: 'video' }

/** The list beside the rail: projects and chats, or what the open area has. */
export function Sidebar(props: Props) {
  const { app, area, onState, onError, onChat, media, onMedia, update } = props
  const { t } = useT()
  const botsOn = !EDITION.features.coding || app.settings.botOptions.enabled
  return (
    <aside className="sidebar" aria-label={t(area === 'bots' ? 'shell.rail.bots' : area === 'automations' ? 'shell.rail.automations' : area === 'media' ? 'shell.rail.media' : 'shell.side.label')}>
      {area === 'media' ? (
        <>
          <h1 className="side-title">{t('shell.rail.media')}</h1>
          <div className="side-panel media-panel">
            <p className="muted small pad">{t('media.panel.hint')}</p>
            <ul className="media-panel-kinds">
              {MEDIA_KINDS.map((k) => (
                <li key={k}>
                  <button className={`media-panel-item ${media === k ? 'on' : ''}`} aria-current={media === k ? 'page' : undefined} onClick={() => onMedia(k)}>
                    <AppIcon name={MEDIA_ICON[k]} size={18} />
                    {t(`media.kind.${k}`)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : area === 'automations' ? (
        <>
          <h1 className="side-title">{t('shell.rail.automations')}</h1>
          <div className="side-panel">
            <AutomationsPanel app={app} onState={onState} onError={onError} onManage={props.onAutomations} onChat={onChat} />
          </div>
        </>
      ) : area === 'bots' ? (
        botsOn ? (
          <div className="side-panel side-bots">
            <BotsPanel app={app} onState={onState} onError={onError} onEditBot={props.onEditBot} onEditLobby={props.onEditLobby} onChat={onChat} settingsOpen={false} />
          </div>
        ) : (
          <>
            <h1 className="side-title">{t('shell.rail.bots')}</h1>
            <div className="empty-box">
              <b>{t('shell.bots.off')}</b>
              <span className="muted small">{t('bots.panel.empty')}</span>
              <div>
                <button
                  className="btn primary"
                  onClick={() => {
                    const s = structuredClone(app.settings)
                    s.botOptions.enabled = true
                    api.settings.set(s).then(onState, onError)
                  }}
                >
                  {t('shell.bots.turnOn')}
                </button>
              </div>
            </div>
          </>
        )
      ) : (
        <Chats {...props} />
      )}
      <UpdateButton update={update} />
    </aside>
  )
}

/** Chats with no project shown before "Show more". */
const LOOSE = 6

function Chats({ app, onState, onError, onChat, projectPage, onProject, onNewProject }: Props) {
  const { t } = useT()
  const mod = app.platform === 'darwin' ? '⌘' : 'Ctrl+'
  const [query, setQuery] = useState('')
  const [more, setMore] = useState(LOOSE)
  const current = projectPage ? null : app.session?.meta.id
  const projects = app.projects.filter((p) => !p.archived)

  // The project on screen is open; others open and close with their arrow.
  const here = projectPage ?? app.projectId
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (here) setOpened((o) => ({ ...o, [here]: true }))
  }, [here])
  const isOpen = (id: string) => opened[id] ?? id === here
  // The "5m" times age while nothing else changes.
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60_000)
    return () => clearInterval(timer)
  }, [])

  const act = (p: Promise<AppState>) => void p.then(onState, onError)
  const newChat = (project: string | null) => {
    onChat()
    act(api.projects.newChat(project))
  }

  // Reordering: drag a project, or Alt+↑/↓ on it.
  const [drag, setDrag] = useState<{ from: string; over?: string; after?: boolean } | null>(null)
  const move = (from: string, to: string, after: boolean) => {
    const ids = projects.map((p) => p.id).filter((id) => id !== from)
    const at = ids.indexOf(to)
    if (at < 0) return
    ids.splice(after ? at + 1 : at, 0, from)
    if (ids.join() !== projects.map((p) => p.id).join()) act(api.projects.reorder(ids))
  }

  const found = useMemo(() => {
    const terms = fold(query).split(/\s+/).filter(Boolean)
    if (!terms.length) return null
    const all = [...app.projects.flatMap((p) => p.sessions.map((s) => ({ s, project: p.name }))), ...app.looseChats.map((s) => ({ s, project: '' }))]
    return all
      .filter(({ s, project }) => {
        const hay = fold(`${s.title} ${project} ${s.preview ?? ''}`)
        return terms.every((x) => hay.includes(x))
      })
      .sort((a, b) => b.s.updatedAt - a.s.updatedAt)
      .slice(0, 60)
  }, [query, app.projects, app.looseChats])

  // ⌘1–9 jumps to the first chats of the project on screen.
  const hint = (s: SessionMeta) => {
    const i = app.sessions.findIndex((x) => x.id === s.id)
    return i >= 0 && i < 9 ? `${s.title} (${mod}${i + 1})` : s.title
  }
  const row = (s: SessionMeta, sub?: string) => <ChatRow key={s.id} app={app} chat={s} active={s.id === current} title={hint(s)} sub={sub} onOpen={() => (onChat(), s.id !== app.session?.meta.id && act(api.sessions.open(s.id)))} onDelete={() => act(api.sessions.remove(s.id))} />

  return (
    <>
      <div className="side-head">
        <h1 className="side-title">{EDITION.name}</h1>
        <button className="side-new" aria-label={t('bots.sidebar.newChat')} title={`${t('bots.sidebar.newChat')} (${mod}N)`} onClick={() => newChat(app.projectId)}>
          <AppIcon name="plus" />
        </button>
      </div>
      <div className="side-search">
        <AppIcon name="search" size={18} />
        <input type="text" value={query} placeholder={t('shell.side.search')} aria-label={t('shell.side.search')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))} />
        {query && (
          <button className="side-clear" aria-label={t('shell.side.clear')} onClick={() => setQuery('')}>
            <AppIcon name="close" size={14} />
          </button>
        )}
      </div>
      <nav className="side-scroll" aria-label={t('shell.side.label')}>
        {found ? (
          <ul className="chat-list" aria-label={t('shell.side.results')}>
            {found.map(({ s, project }) => row(s, project))}
            {!found.length && <li className="muted small side-note">{t('shell.side.none', { query: query.trim() })}</li>}
          </ul>
        ) : (
          <>
            <div className="side-group">
              <h2>{t('shell.rail.projects')}</h2>
              <button className="side-act" aria-label={t('shell.projects.new')} title={t('shell.projects.new')} onClick={onNewProject}>
                <AppIcon name="plus" size={18} />
              </button>
            </div>
            {!projects.length && <p className="muted small side-note">{t('shell.side.noProjects')}</p>}
            <ul className="project-list">
              {projects.map((p, i) => {
                const open = isOpen(p.id)
                const busy = p.sessions.some((s) => app.awaitingSessions.includes(s.id)) ? 'awaiting' : p.sessions.some((s) => app.runningSessions.includes(s.id)) ? 'working' : null
                return (
                  <li
                    key={p.id}
                    className={`project ${drag?.from === p.id ? 'dragging' : ''} ${drag?.over === p.id ? (drag.after ? 'drop-after' : 'drop-before') : ''}`}
                    onDragOver={(e) => {
                      if (!drag) return
                      e.preventDefault()
                      const r = e.currentTarget.getBoundingClientRect()
                      const after = e.clientY > r.top + r.height / 2
                      if (drag.over !== p.id || drag.after !== after) setDrag({ ...drag, over: p.id, after })
                    }}
                    onDrop={(e) => {
                      if (!drag) return
                      e.preventDefault()
                      if (drag.from !== p.id) move(drag.from, p.id, !!drag.after)
                      setDrag(null)
                    }}
                  >
                    <div
                      className={`project-row ${projectPage === p.id ? 'active' : ''}`}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', p.name)
                        setDrag({ from: p.id })
                      }}
                      onDragEnd={() => setDrag(null)}
                    >
                      <button className="project-fold" aria-expanded={open} aria-label={t(open ? 'shell.side.hideChats' : 'shell.side.showChats', { name: p.name })} onClick={() => setOpened((o) => ({ ...o, [p.id]: !open }))}>
                        <ProjectTile name={p.name} />
                        <span className="project-chev">
                          <AppIcon name="right" size={16} />
                        </span>
                      </button>
                      <button
                        className="project-open"
                        aria-current={projectPage === p.id ? 'page' : undefined}
                        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                        title={`${p.folder ?? p.name}\n${t('bots.sidebar.reorder')}`}
                        onClick={() => onProject(p.id)}
                        onKeyDown={(e) => {
                          if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                          e.preventDefault()
                          const j = e.key === 'ArrowUp' ? i - 1 : i + 1
                          if (projects[j]) move(p.id, projects[j].id, j > i)
                        }}
                      >
                        <span className="project-name">{p.name}</span>
                        {!open && busy && <span className={`side-dot ${busy}`} role="img" aria-label={t(busy === 'awaiting' ? 'bots.sidebar.folderAwaiting' : 'bots.sidebar.folderWorking')} />}
                      </button>
                      <span className="project-acts">
                        <button className="side-act" aria-label={t('shell.side.newChatIn', { name: p.name })} title={t('bots.sidebar.newChat')} onClick={() => newChat(p.id)}>
                          <AppIcon name="plus" size={16} />
                        </button>
                        <ProjectMenu project={p} app={app} onState={onState} onError={onError} onProject={onProject} />
                      </span>
                    </div>
                    <Fold open={open}>
                      <ul className="chat-list nested">
                        {!p.sessions.length && <li className="muted small side-note">{t('bots.sidebar.noChats')}</li>}
                        {p.sessions.map((s) => row(s))}
                      </ul>
                    </Fold>
                  </li>
                )
              })}
            </ul>
            {app.looseChats.length > 0 && (
              <>
                <div className="side-group">
                  <h2>{t('shell.side.loose')}</h2>
                  <button className="side-act" aria-label={t('shell.side.newLoose')} title={t('shell.side.newLoose')} onClick={() => newChat(null)}>
                    <AppIcon name="plus" size={18} />
                  </button>
                </div>
                <ul className="chat-list">
                  {app.looseChats.slice(0, more).map((s) => row(s))}
                </ul>
                {app.looseChats.length > more && (
                  <button className="link small side-more" onClick={() => setMore((n) => n + 20)}>
                    {t('shell.side.more', { count: app.looseChats.length - more })}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </nav>
    </>
  )
}

/** Archive or delete a project, from the sidebar and its page. */
export function ProjectMenu({ project: p, app, onState, onError, onProject, onRemoved }: { project: ProjectView; app: AppState; onState: (s: AppState) => void; onError: (e: unknown) => void; onProject?: (id: string) => void; onRemoved?: () => void }) {
  const { t } = useT()
  const running = p.sessions.filter((s) => app.runningSessions.includes(s.id)).length
  const act = (x: Promise<AppState>) => void x.then((s) => (onState(s), onRemoved?.()), onError)
  return (
    <Menu
      label={t('shell.project.menu', { name: p.name })}
      title={t('bots.panel.more')}
      className="side-act"
      align="end"
      items={[
        onProject && { id: 'open', label: t('shell.project.open'), icon: 'projects', onSelect: () => onProject(p.id) },
        p.archived
          ? { id: 'restore', label: t('shell.project.restore'), icon: 'undo', onSelect: () => act(api.projects.update(p.id, { archived: false })) }
          : {
              id: 'archive',
              label: t('shell.project.archive'),
              hint: t('shell.project.archiveHint'),
              icon: 'archive',
              onSelect: () => {
                if (running && !confirm(t('shell.project.archiveRunning', { count: running, name: p.name }))) return
                act(api.projects.update(p.id, { archived: true }))
              },
            },
        {
          id: 'delete',
          label: t('shell.project.delete'),
          icon: 'close',
          danger: true,
          onSelect: () => confirm(`${t('shell.project.confirmDelete', { name: p.name })}\n\n${t(p.folder ? 'shell.project.deleteFolderNote' : 'shell.project.deleteNote')}`) && act(api.projects.remove(p.id)),
        },
      ]}
    >
      <AppIcon name="more" size={16} />
    </Menu>
  )
}

/** One chat: its title and when it last changed, or what it is waiting for. */
function ChatRow({ app, chat: s, active, title, sub, onOpen, onDelete }: { app: AppState; chat: SessionMeta; active: boolean; title: string; sub?: string; onOpen: () => void; onDelete: () => void }) {
  const { t } = useT()
  const fmt = useFormat()
  const awaiting = app.awaitingSessions.includes(s.id)
  const working = app.runningSessions.includes(s.id)
  const renamed = useChanged(s.title)
  const status = awaiting ? t(app.questions.some((q) => q.sessionId === s.id) ? 'bots.sidebar.hasQuestion' : 'bots.sidebar.needsApproval') : working ? t('bots.sidebar.working') : ''
  return (
    <li className={`chat-row ${active ? 'active' : ''}`}>
      <button className="chat-open" aria-current={active ? 'page' : undefined} title={[title, status].filter(Boolean).join('\n')} onClick={onOpen}>
        <span className="chat-row-text">
          <span key={s.title} className={`chat-row-title ${renamed ? 'title-in' : ''}`}>
            {s.title}
          </span>
          {sub && <span className="muted small ellipsis">{sub}</span>}
        </span>
        {status ? (
          <span className={`side-dot ${awaiting ? 'awaiting' : 'working'}`} role="img" aria-label={status} />
        ) : (
          <span className="chat-row-time">{fmt.ago(s.updatedAt)}</span>
        )}
      </button>
      <button className="chat-del" aria-label={t('bots.sidebar.deleteChatNamed', { title: s.title })} title={t('bots.sidebar.deleteChat')} onClick={() => confirm(t('bots.sidebar.confirmDelete', { title: s.title })) && onDelete()}>
        <AppIcon name="close" size={14} />
      </button>
    </li>
  )
}
