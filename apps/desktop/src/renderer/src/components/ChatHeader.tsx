import type { AppState } from '../../../shared/ipc'
import { basename } from '../lib/format'
import { useT } from '../lib/i18n'
import { useChanged } from '../lib/motion'
import { useCast } from '../lib/cast'
import { AppIcon } from './icons'

interface Props {
  app: AppState
  /** Whether the files panel (right) and the terminal (bottom) are open, and their switches. */
  panels: { bottom: boolean; right: boolean; /** The main chat has neither: it works in no folder of yours. */ hidden?: boolean; onBottom: () => void; onRight: () => void; /** The page that runs beside this chat, once there is one. */ preview: boolean; onPreview: () => void }
  onProject: (id: string) => void
  /** Bot and group chats have a header of their own: only the panel buttons show, in its corner. */
  bare?: boolean
}

/** The chat's title and project, and the buttons for its files and terminal. */
export function ChatHeader({ app, panels, onProject, bare }: Props) {
  const { t } = useT()
  const mac = app.platform === 'darwin'
  const chat = app.session?.meta
  const project = app.projects.find((p) => p.id === app.projectId)
  const fresh = !app.session?.messages.length
  const cast = useCast()
  const home = !!chat?.main
  const title = home ? cast.main.name : fresh ? t('bots.sidebar.newChat') : (chat?.title ?? '')
  const renamed = useChanged(title)
  return (
    <header className={`main-head ${bare ? 'bare' : ''}`}>
      {!bare && (
        <div className="main-head-text">
          {/* Keyed: the name Nino gives a chat writes itself in. */}
          <h1 key={title} className={`ellipsis ${renamed ? 'title-in' : ''}`} title={title}>
            {title}
          </h1>
          {home ? null : project ? (
            <button className="main-head-project ellipsis" title={project.folder ?? undefined} onClick={() => onProject(project.id)}>
              {project.name}
            </button>
          ) : (
            app.workspace && !app.ownFolder && (
              <span className="muted ellipsis" title={app.workspace}>
                {basename(app.workspace)}
              </span>
            )
          )}
        </div>
      )}
      {app.preview && (
        <button className={`head-btn head-preview ${panels.preview ? 'on' : ''}`} aria-pressed={panels.preview} aria-label={t('preview.title')} title={`${t(panels.preview ? 'preview.close' : 'preview.open')}: ${app.preview.title}`} onClick={panels.onPreview}>
          <AppIcon name="eye" size={22} />
          {!panels.preview && app.preview.up && <i className="head-dot" />}
        </button>
      )}
      {!panels.hidden && (<>
      <button className={`head-btn ${panels.right ? 'on' : ''}`} aria-pressed={panels.right} aria-label={t('chat.statusbar.files')} title={t('chat.statusbar.filesTitle', { key: mac ? '⌥⌘B' : 'Ctrl+Alt+B' })} onClick={panels.onRight}>
        <AppIcon name="folder" size={22} />
      </button>
      <button className={`head-btn ${panels.bottom ? 'on' : ''}`} aria-pressed={panels.bottom} aria-label={t('chat.statusbar.terminal')} title={t('chat.statusbar.terminalTitle', { key: mac ? '⌘J' : 'Ctrl+J' })} onClick={panels.onBottom}>
        <AppIcon name="terminal" size={22} />
      </button>
      </>)}
    </header>
  )
}
