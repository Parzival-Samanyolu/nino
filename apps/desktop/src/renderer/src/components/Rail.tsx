import type { AppState, Settings, UpdateStatus } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { EDITION } from '../../../shared/edition'
import { useT } from '../lib/i18n'
import { useCast } from '../lib/cast'
import { AppIcon } from './icons'
import { Nino } from './Nino'
import { boardOf } from './TasksPage'
import { UpdateMark, updateWaits } from './UpdateCard'

export type Area = 'home' | 'chats' | 'tasks' | 'projects' | 'bots' | 'automations' | 'media'

const LABELS: Record<Exclude<Area, 'home'>, MessageKey> = { chats: 'shell.rail.chats', tasks: 'shell.rail.tasks', projects: 'shell.rail.projects', bots: 'shell.rail.bots', automations: 'shell.rail.auto', media: 'shell.rail.media' }
const TITLES: Partial<Record<Area, MessageKey>> = { automations: 'shell.rail.automations' }

/** The areas this build has, in rail order. */
const AREAS: Area[] = EDITION.features.coding ? ['home', 'chats', 'tasks', 'projects', 'bots', 'automations', 'media'] : ['bots', 'automations', 'media']
/** Your chats: what closing a page goes back to. */
export const CHATS: Area = EDITION.features.coding ? 'chats' : AREAS[0]
/** The areas on show: Bots only once they're turned on (Settings, Bots). */
export const areasFor = (s: Settings): Area[] => AREAS.filter((a) => a !== 'bots' || !EDITION.features.coding || s.botOptions.enabled)

interface Props {
  app: AppState
  /** The area on screen; null while Settings is. */
  area: Area | null
  onArea: (a: Area) => void
  onSettings: () => void
  shortcut: string
  update: UpdateStatus
}

/** The app's areas down the left edge, with Settings at the bottom. */
export function Rail({ app, area, onArea, onSettings, shortcut, update }: Props) {
  const { t } = useT()
  const replies = app.bots.filter((b) => b.unread).length + app.lobbies.filter((l) => l.unread).length
  const cast = useCast()
  const waiting = boardOf(app).needsYou.filter((x) => x.sessionId !== app.session?.meta.id || x.state === 'review').length
  const busy = app.runningSessions.includes(app.main.id)
  const dot: Partial<Record<Area, string | false>> = {
    home: (app.main.unread || (app.awaitingSessions.includes(app.main.id) && app.session?.meta.id !== app.main.id)) && t('home.unread'),
    tasks: waiting > 0 && t('shell.rail.waiting', { count: waiting }),
    bots: replies > 0 && t('bots.sidebar.newReplies', { count: replies }),
    automations: app.automations.unread > 0 && t('home.unread'),
  }
  return (
    <nav className="rail" aria-label={t('shell.rail.label')}>
      {areasFor(app.settings).map((id) => (
        <button key={id} className={`rail-item ${area === id ? 'on' : ''}`} aria-current={area === id ? 'page' : undefined} title={TITLES[id] ? t(TITLES[id]) : undefined} onClick={() => onArea(id)}>
          <span className="rail-tile">
            {id !== 'home' ? <AppIcon name={id} size={22} /> : app.settings.appearance.nino.show ? <Nino size={30} mood={busy ? 'thinking' : 'idle'} move={app.settings.appearance.nino.move && busy && area !== 'home' && area !== 'chats'} /> : <AppIcon name="home" size={22} />}
            {dot[id] && <span className="rail-dot" role="img" aria-label={dot[id]} />}
          </span>
          <span className="rail-label">{id === 'home' ? cast.main.name : t(LABELS[id])}</span>
        </button>
      ))}
      <div className="spacer" />
      {area === 'home' && updateWaits(update) && <UpdateMark app={app} update={update} />}
      {/* The gear stands alone; its name is in the tooltip. */}
      <button className={`rail-item ${area === null ? 'on' : ''}`} aria-current={area === null ? 'page' : undefined} aria-label={t('bots.sidebar.settings')} title={`${t('bots.sidebar.settings')} (${shortcut})`} onClick={onSettings}>
        <span className="rail-tile">
          <AppIcon name="settings" size={22} />
        </span>
      </button>
    </nav>
  )
}
