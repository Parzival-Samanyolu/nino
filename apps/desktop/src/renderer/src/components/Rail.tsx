import type { AppState, Settings } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { EDITION } from '../../../shared/edition'
import { useT } from '../lib/i18n'
import { AppIcon } from './icons'
import { boardOf } from './TasksPage'

export type Area = 'chats' | 'tasks' | 'projects' | 'bots' | 'automations' | 'media'

const LABELS: Record<Area, MessageKey> = { chats: 'shell.rail.chats', tasks: 'shell.rail.tasks', projects: 'shell.rail.projects', bots: 'shell.rail.bots', automations: 'shell.rail.auto', media: 'shell.rail.media' }
const TITLES: Partial<Record<Area, MessageKey>> = { automations: 'shell.rail.automations' }

/** The areas this build has, in rail order. */
const AREAS: Area[] = EDITION.features.coding ? ['chats', 'tasks', 'projects', 'bots', 'automations', 'media'] : ['bots', 'automations', 'media']
/** Where the app starts, and goes back to. */
export const HOME = AREAS[0]
/** The areas on show: Bots only once they're turned on (Settings, Bots). */
export const areasFor = (s: Settings): Area[] => AREAS.filter((a) => a !== 'bots' || !EDITION.features.coding || s.botOptions.enabled)

interface Props {
  app: AppState
  /** The area on screen; null while Settings is. */
  area: Area | null
  onArea: (a: Area) => void
  onSettings: () => void
  shortcut: string
}

/** The app's areas down the left edge, with Settings at the bottom. */
export function Rail({ app, area, onArea, onSettings, shortcut }: Props) {
  const { t } = useT()
  const replies = app.bots.filter((b) => b.unread).length + app.lobbies.filter((l) => l.unread).length
  const waiting = boardOf(app).needsYou.filter((x) => x.sessionId !== app.session?.meta.id || x.state === 'review').length
  const dot: Partial<Record<Area, string | false>> = {
    tasks: waiting > 0 && t('shell.rail.waiting', { count: waiting }),
    bots: replies > 0 && t('bots.sidebar.newReplies', { count: replies }),
    automations: app.automations.unread > 0 && t('auto.inbox.unread', { count: app.automations.unread }),
  }
  return (
    <nav className="rail" aria-label={t('shell.rail.label')}>
      {areasFor(app.settings).map((id) => (
        <button key={id} className={`rail-item ${area === id ? 'on' : ''}`} aria-current={area === id ? 'page' : undefined} title={TITLES[id] ? t(TITLES[id]) : undefined} onClick={() => onArea(id)}>
          <span className="rail-tile">
            <AppIcon name={id} size={22} />
            {dot[id] && <span className="rail-dot" role="img" aria-label={dot[id]} />}
          </span>
          <span className="rail-label">{t(LABELS[id])}</span>
        </button>
      ))}
      <div className="spacer" />
      {/* The gear stands alone; its name is in the tooltip. */}
      <button className={`rail-item ${area === null ? 'on' : ''}`} aria-current={area === null ? 'page' : undefined} aria-label={t('bots.sidebar.settings')} title={`${t('bots.sidebar.settings')} (${shortcut})`} onClick={onSettings}>
        <span className="rail-tile">
          <AppIcon name="settings" size={22} />
        </span>
      </button>
    </nav>
  )
}
