import { useRef, useState } from 'react'
import { dress, PLAIN_THEMES, type Look, type ThemeInfo } from '@harness/core/themes'
import type { AppState, Settings } from '../../../shared/ipc'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { offerTheme, talkToNino, useOwnThemes, useThemes } from '../lib/themes'
import { AppIcon } from './icons'
import { Menu } from './Menu'
import { AskDialog } from './Themes'
import { Segmented } from './fields'

type Theme = Settings['appearance']['theme']

/** A small drawing of the app in black and white (see shell.css). */
const Plain = ({ theme }: { theme: string }) => (
  <span className="theme-shot" data-shot={theme}>
    <i className="ts-side" />
    <i className="ts-bubble" />
    <i className="ts-line" />
    <i className="ts-line short" />
    <i className="ts-box" />
  </span>
)

/** A small drawing of the app in a color theme: its own colors, border and scene. */
export const LookShot = ({ look }: { look: Look }) => {
  // A card is as wide as a thumb: the scene in full would take about 10 MB of memory for each.
  const small = look.scene?.image.startsWith('nino-media://theme/') ? { ...look, scene: { image: `${look.scene.image}&small` } } : look
  const { vars, parts } = dress('shot', small)
  return (
    <span className="look-shot" data-shot-parts={parts} style={vars as React.CSSProperties}>
      <i className="ls-rail" />
      <i className="ls-strip" />
      <i className="ls-page">
        <i className="ls-scene" />
        <i className="ls-bubble" />
        <i className="ls-line" />
        <i className="ls-line short" />
        <i className="ls-box">
          <i className="ls-send" />
        </i>
      </i>
      <i className="ls-stripe" />
    </span>
  )
}

/** Both looks of a theme that has two, side by side; else the one it has. */
export const ThemeShot = ({ theme }: { theme: ThemeInfo }) => (
  <>
    {theme.light && <LookShot look={theme.light} />}
    {theme.dark && <LookShot look={theme.dark} />}
  </>
)

export const useThemeName = () => {
  const { t } = useT()
  return (theme: Pick<ThemeInfo, 'id' | 'name'>) => (theme.id.startsWith('my:') || theme.name ? theme.name : t(`settings.theme.${theme.id}` as MessageKey))
}

interface Props {
  value: Theme
  onChange: (t: Theme) => void
  /** First-run setup: only the themes, without making or sharing any. */
  simple?: boolean
  mode?: Settings['appearance']['themeMode']
  onMode?: (m: Settings['appearance']['themeMode']) => void
  onState?: (s: AppState) => void
  onError?: (e: unknown) => void
}

/** The themes as pictures to pick from: arrow keys move the choice, Tab leaves the group. */
export function ThemePicker({ value, onChange, simple, mode, onMode, onState, onError }: Props) {
  const { t } = useT()
  const name = useThemeName()
  const own = useOwnThemes()
  const { mine } = useThemes()
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const [ask, setAsk] = useState<{ kind: 'rename' | 'delete'; theme: ThemeInfo } | null>(null)
  const [said, setSaid] = useState('')
  const all: Theme[] = [...own.map((x) => x.id), ...(simple ? [] : mine.map((x) => x.id)), ...PLAIN_THEMES] as Theme[]
  // One that is gone shows as the main theme, so that is the one marked.
  const on = all.includes(value) ? value : 'azerbaijan'
  const failed = (e: unknown) => onError?.(e)
  const onKey = (e: React.KeyboardEvent, id: Theme) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = all[(all.indexOf(id) + step + all.length) % all.length]
    onChange(next)
    refs.current.get(next)?.focus()
  }
  const card = (id: Theme, label: string, shot: React.ReactNode) => (
    <button
      key={id}
      ref={(el) => void (el ? refs.current.set(id, el) : refs.current.delete(id))}
      type="button"
      role="radio"
      aria-checked={id === on}
      tabIndex={id === on ? 0 : -1}
      className={`theme-card ${id === on ? 'on' : ''}`}
      onClick={() => onChange(id)}
      onKeyDown={(e) => onKey(e, id)}
    >
      <span className="theme-frame" aria-hidden>
        {shot}
      </span>
      <span className="ellipsis">{label}</span>
    </button>
  )
  const chosen = [...own, ...mine].find((x) => x.id === on)
  return (
    <div className="theme-groups" role="radiogroup" aria-label={t('settings.general.theme')}>
      <div className="themes">{own.map((x) => card(x.id as Theme, name(x), <ThemeShot theme={x} />))}</div>
      {!simple && chosen?.light && chosen.dark && onMode && (
        <div className="theme-mode">
          <span>{t('themes.mode')}</span>
          <Segmented
            label={t('themes.mode')}
            value={mode ?? 'system'}
            options={[
              { value: 'system', label: t('settings.theme.system') },
              { value: 'light', label: t('settings.theme.light') },
              { value: 'dark', label: t('settings.theme.dark') },
            ]}
            onChange={onMode}
          />
        </div>
      )}
      {!simple && (
        <>
          <h4>{t('themes.mine')}</h4>
          <div className="themes">
            {mine.map((x) => (
              <div key={x.id} className="theme-own">
                {card(x.id as Theme, x.name, <ThemeShot theme={x} />)}
                <Menu
                  label={t('themes.menu', { name: x.name })}
                  className="theme-more"
                  align="end"
                  items={[
                    { id: 'edit', label: t('themes.edit'), icon: 'pencil', onSelect: () => void api.themes.edit(x.id).then(() => talkToNino(t('themes.editSay', { name: x.name })), failed) },
                    { id: 'rename', label: t('themes.rename'), icon: 'file', onSelect: () => setAsk({ kind: 'rename', theme: x }) },
                    { id: 'copy', label: t('themes.copy'), icon: 'plus', onSelect: () => void api.themes.copy(x.id, t('themes.copyName', { name: x.name })).catch(failed) },
                    { id: 'share', label: t('themes.share'), icon: 'download', onSelect: () => void api.themes.export(x.id).then((ok) => ok && setSaid(t('themes.shared')), failed) },
                    { id: 'delete', label: t('common.delete'), icon: 'close', danger: true, onSelect: () => setAsk({ kind: 'delete', theme: x }) },
                  ]}
                >
                  <AppIcon name="more" size={18} />
                </Menu>
              </div>
            ))}
            <button type="button" className="theme-card theme-new" onClick={() => talkToNino(t('themes.makeSay'))}>
              <span className="theme-frame">
                <AppIcon name="plus" size={26} />
              </span>
              <span className="ellipsis">{t('themes.make')}</span>
            </button>
          </div>
          <button type="button" className="link small theme-file" onClick={() => void api.themes.open().then((o) => o && offerTheme(o), failed)}>
            {t('themes.openFile')}
          </button>
          <p className="muted small theme-said" role="status">
            {said}
          </p>
          <h4>{t('themes.plain')}</h4>
        </>
      )}
      <div className="themes">
        {PLAIN_THEMES.map((id) =>
          card(
            id,
            t(`settings.theme.${id}`),
            id === 'system' ? (
              <>
                <Plain theme="light" />
                <Plain theme="dark" />
              </>
            ) : (
              <Plain theme={id} />
            ),
          ),
        )}
      </div>
      {ask && (
        <AskDialog
          title={ask.kind === 'delete' ? t('themes.deleteAsk', { name: ask.theme.name }) : t('themes.rename')}
          text={ask.kind === 'delete' ? t('themes.deleteText') : undefined}
          field={ask.kind === 'rename' ? { label: t('themes.name'), value: ask.theme.name } : undefined}
          yes={ask.kind === 'delete' ? t('common.delete') : t('common.save')}
          danger={ask.kind === 'delete'}
          onClose={() => setAsk(null)}
          onYes={(text) => (ask.kind === 'delete' ? api.themes.remove(ask.theme.id).then((s) => onState?.(s)) : api.themes.rename(ask.theme.id, text)).catch(failed)}
        />
      )}
    </div>
  )
}
