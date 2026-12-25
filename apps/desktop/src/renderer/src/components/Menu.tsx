import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppIcon, type AppIconName } from './icons'

export interface MenuItem {
  id: string
  label: string
  /** A muted second line. */
  hint?: string
  icon?: AppIconName
  /** Set on items that are on or off (`kind`), or one choice of several. */
  checked?: boolean
  kind?: 'check' | 'radio'
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

interface Props {
  /** What the button shows. */
  children: ReactNode
  /** The button's name when it shows only an icon, and the menu's name. */
  label: string
  title?: string
  className?: string
  items: (MenuItem | null | undefined | false)[]
  /** Which way it opens, and which edge of the button it lines up with. */
  side?: 'up' | 'down'
  align?: 'start' | 'end'
  /** The button's text is its name already. */
  named?: boolean
}

/** A button with a small menu: arrow keys move, Enter picks, Esc closes and goes back to the button. */
export function Menu({ children, label, title, className = '', items, side = 'down', align = 'start', named }: Props) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const shown = items.filter((x): x is MenuItem => !!x)

  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    ;(list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus()
    const away = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) close(false)
    }
    window.addEventListener('mousedown', away)
    return () => window.removeEventListener('mousedown', away)
  }, [open])

  const onKey = (e: React.KeyboardEvent) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
    const i = all.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? (i + 1) % all.length : e.key === 'ArrowUp' ? (i - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null
    if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), close())
    else if (e.key === 'Tab') close(false)
    else if (to != null) (e.preventDefault(), all[to]?.focus())
  }

  return (
    <div className="pop">
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={named ? undefined : label}
        title={title ?? (named ? undefined : label)}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => !open && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.preventDefault(), setOpen(true))}
      >
        {children}
      </button>
      {open && (
        <div className={`pop-menu ${side} ${align}`} role="menu" aria-label={label} ref={list} onKeyDown={onKey}>
          {shown.map((x) => (
            <button
              key={x.id}
              type="button"
              role={x.kind === 'radio' ? 'menuitemradio' : x.kind === 'check' ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={x.kind ? !!x.checked : undefined}
              className={x.danger ? 'danger' : ''}
              disabled={x.disabled}
              onClick={() => {
                close()
                x.onSelect()
              }}
            >
              {x.icon && <AppIcon name={x.icon} size={18} />}
              <span className="pop-text">
                <span>{x.label}</span>
                {x.hint && <span className="muted small">{x.hint}</span>}
              </span>
              {x.kind && <span className="pop-check">{x.checked && <AppIcon name="check" size={16} />}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
