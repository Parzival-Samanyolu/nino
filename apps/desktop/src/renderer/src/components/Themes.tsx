import { useEffect, useId, useRef, useState } from 'react'
import type { AppState } from '../../../shared/ipc'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { isThemeFile, offerTheme, useThemes } from '../lib/themes'
import { ThemeShot } from './ThemePicker'

interface Acts {
  onState: (s: AppState) => void
  onError: (e: unknown) => void
}

/** Shows while a theme is being tried on: keep it, or go back to the one before. */
export function ThemeBar({ onState, onError }: Acts) {
  const { t } = useT()
  const { draft } = useThemes()
  if (!draft) return null
  return (
    <div className="theme-bar" role="region" aria-label={t('themes.trying', { name: draft.name })}>
      <span className="ellipsis" title={draft.name}>{t('themes.trying', { name: draft.name })}</span>
      <button className="btn ghost" onClick={() => void api.themes.drop().catch(onError)}>
        {t('themes.drop')}
      </button>
      <button className="btn primary" onClick={() => void api.themes.keep().then(onState, onError)}>
        {t('themes.keep')}
      </button>
    </div>
  )
}

/** One short question, with a line to type in when it needs one. */
export function AskDialog({ title, text, field, yes, no, danger, children, onYes, onClose }: { title: string; text?: string; field?: { label: string; value: string }; yes: string; no?: string; danger?: boolean; children?: React.ReactNode; onYes: (text: string) => Promise<unknown>; onClose: () => void }) {
  const { t } = useT()
  const ids = useId()
  const dialog = useRef<HTMLFormElement>(null)
  const [value, setValue] = useState(field?.value ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const input = dialog.current?.querySelector('input')
    if (input) input.select()
    else dialog.current?.querySelector<HTMLElement>('button[type=submit]')?.focus()
    return () => before?.focus?.()
  }, [])
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !busy) (e.stopPropagation(), onClose())
    if (e.key !== 'Tab') return
    const f = [...(dialog.current?.querySelectorAll<HTMLElement>('input, button:not([disabled])') ?? [])]
    const i = f.indexOf(document.activeElement as HTMLElement)
    if (e.shiftKey && i <= 0) (e.preventDefault(), f.at(-1)?.focus())
    else if (!e.shiftKey && i === f.length - 1) (e.preventDefault(), f[0]?.focus())
  }
  return (
    <div className="overlay" onMouseDown={() => !busy && onClose()}>
      <form
        ref={dialog}
        className="dialog ask-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-t`}
        aria-busy={busy}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKey}
        onSubmit={(e) => {
          e.preventDefault()
          setBusy(true)
          void onYes(value).finally(onClose)
        }}
      >
        <span className="dialog-title" id={`${ids}-t`}>
          {title}
        </span>
        {text && <p>{text}</p>}
        {children}
        {field && <input type="text" aria-label={field.label} value={value} maxLength={40} onChange={(e) => setValue(e.target.value)} />}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {no ?? t('common.cancel')}
          </button>
          <button type="submit" className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy || (!!field && !value.trim())}>
            {yes}
          </button>
        </div>
      </form>
    </div>
  )
}

/** A theme file somebody opened, or dropped on the window: what it looks like, and whether to add it. */
export function ThemeOfferDialog({ onState, onError }: Acts) {
  const { t } = useT()
  const { offer } = useThemes()
  const fail = useRef(onError)
  fail.current = onError
  useEffect(() => {
    const over = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault()
    const drop = (e: DragEvent) => {
      const file = [...(e.dataTransfer?.files ?? [])].find((f) => isThemeFile(f.name))
      if (!file) return
      e.preventDefault()
      void file.text().then((text) => api.themes.read(text)).then(offerTheme, (err) => fail.current(err))
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => (window.removeEventListener('dragover', over), window.removeEventListener('drop', drop))
  }, [])
  if (!offer) return null
  const { ticket, theme } = offer
  const answer = (yes: boolean) => api.themes.answer(ticket, yes).then((s) => s && onState(s), onError)
  return (
    <AskDialog
      key={ticket}
      title={t('themes.offer')}
      yes={t('themes.use')}
      no={t('themes.notNow')}
      onYes={() => answer(true)}
      onClose={() => {
        offerTheme(null)
        void answer(false)
      }}
    >
      <div className="offer">
        <span className="theme-frame" aria-hidden>
          <ThemeShot theme={theme} />
        </span>
        <div>
          <b>{theme.name}</b>
          {theme.by && <span className="muted small">{t('themes.by', { who: theme.by })}</span>}
          {theme.credit && <span className="muted small">{theme.credit}</span>}
          <span className="muted small">{t('themes.offerText')}</span>
        </div>
      </div>
    </AskDialog>
  )
}

const COMMONS = 'https://commons.wikimedia.org/wiki/File:'
const CREDITS = [
  { id: 'yanar-dag', file: 'Yanar_Dagh.JPG', who: 'Frokor', license: '3.0' },
  { id: 'old-city', file: 'Shamakhi_gates_of_the_Fortress_of_Baku.jpg', who: 'Interfase', license: '3.0' },
  { id: 'sheki', file: 'Palace_of_Shaki_Khans_(Şəki_xan_sarayı).jpg', who: 'Petar Milošević', license: '4.0' },
  { id: 'goygol', file: 'Lake_Goy-Gol_and_Kapaz_mountain.jpg', who: 'GulyaH', license: '4.0' },
] as const

/** Whose photos the app's scenes are drawn from. */
export function PictureCredits() {
  const { t } = useT()
  const open = (url: string) => () => void api.app.openExternal(url)
  return (
    <ul className="credits">
      {CREDITS.map((c) => (
        <li key={c.id}>
          <b>{t(`settings.theme.${c.id}`)}</b>
          <button className="link small" onClick={open(COMMONS + encodeURI(c.file))}>
            {t('themes.creditFrom', { who: c.who })} ↗
          </button>
          <button className="link small" onClick={open(`https://creativecommons.org/licenses/by-sa/${c.license}/`)}>
            CC BY-SA {c.license} ↗
          </button>
        </li>
      ))}
    </ul>
  )
}
