import { useRef } from 'react'
import type { Settings } from '../../../shared/ipc'
import { useT } from '../lib/i18n'

type Theme = Settings['appearance']['theme']

const THEMES = ['system', 'light', 'dark', 'oled', 'contrast'] as const satisfies readonly Theme[]

/** A small drawing of the app in one theme's colors (see shell.css). */
const Preview = ({ theme }: { theme: string }) => (
  <span className="theme-shot" data-shot={theme}>
    <i className="ts-side" />
    <i className="ts-bubble" />
    <i className="ts-line" />
    <i className="ts-line short" />
    <i className="ts-box" />
  </span>
)

/** The themes as pictures to pick from: arrow keys move the choice, Tab leaves the group. */
export function ThemePicker({ value, onChange }: { value: Theme; onChange: (t: Theme) => void }) {
  const { t } = useT()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const j = (i + step + THEMES.length) % THEMES.length
    onChange(THEMES[j])
    refs.current[j]?.focus()
  }
  return (
    <div className="themes" role="radiogroup" aria-label={t('settings.general.theme')}>
      {THEMES.map((id, i) => (
        <button
          key={id}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={id === value}
          tabIndex={id === value ? 0 : -1}
          className={`theme-card ${id === value ? 'on' : ''}`}
          onClick={() => onChange(id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          <span className="theme-frame" aria-hidden>
            {id === 'system' ? (
              <>
                <Preview theme="light" />
                <Preview theme="dark" />
              </>
            ) : (
              <Preview theme={id} />
            )}
          </span>
          <span>{t(`settings.theme.${id}`)}</span>
        </button>
      ))}
    </div>
  )
}
