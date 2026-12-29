import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { AppState, UpdateStatus } from '../../../../shared/ipc'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import { formatCombo, isMac, matchesShortcut, shortcutFor } from '../../lib/shortcuts'
import type { PageProps, Save } from './common'
import { Icon } from './icons'
import { DEFAULT_PAGE, pageEntry, pageShown, resolvePage, searchSettings, visibleTabs, type SearchHit } from './tree'
import { errorText as clean } from '../../lib/errors'

interface Props {
  app: AppState
  /** The open tab's id, or a section's id to open its tab scrolled to it (see tree.tsx). */
  page: string
  onPage: (id: string) => void
  onState: (s: AppState) => void
  onClose: () => void
  update: UpdateStatus
  /** Opens the bot dialog over Settings. */
  onEditBot: (id?: string) => void
}


const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary'

/** Settings in place of the sidebar and chat: the groups with a search field on the left, one group at a time on the right. */
export function SettingsPage({ app, page, onPage, onState, onClose, update, onEditBot }: Props) {
  const { t, lang } = useT()
  const { tab: shownTab } = pageEntry(page)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  /** Where to scroll after a tab renders: a section, and a row in it to highlight (its `data-row` values, tried in order). */
  const [target, setTarget] = useState<{ section: string | null; rows: string[]; n: number } | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const items = useRef(new Map<string, HTMLButtonElement>())
  /** Set while a page change comes from open(), which sets its own target. */
  const opening = useRef(false)
  const mac = isMac(app.platform)
  // Sections for features that are turned off leave their tab and search.
  const tabs = useMemo(() => visibleTabs(app.settings), [app.settings])
  const tab = tabs.find((tb) => tb.id === shownTab.id) ?? shownTab

  // Text and number fields save on blur, which an unmounting input never gets: blur first.
  const close = () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    onClose()
  }
  const fail = (e: unknown) => setNotice({ ok: false, text: clean(e) })
  const save: Save = (fn) => void api.settings.set(fn(structuredClone(app.settings))).then(onState, fail)
  /** Opens a tab, or a section's tab scrolled to it (and to the row in it that `rows` names). */
  const open = (id: string, rows: string[] = []) => {
    const to = resolvePage(id, app.settings)
    const { section } = pageEntry(to)
    setNotice(null)
    setTarget({ section: section?.id ?? null, rows: rows.filter(Boolean), n: Date.now() })
    if (to !== page) {
      opening.current = true
      onPage(to)
    }
  }

  // Focus goes back where it was on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    items.current.get(tab.id)?.focus()
    return () => void (opener?.isConnected && opener.focus())
  }, [])

  // Opened elsewhere (at launch, or a deep link while open): scroll to its section.
  useEffect(() => {
    if (opening.current) return void (opening.current = false)
    setTarget({ section: pageEntry(page).section?.id ?? null, rows: [], n: Date.now() })
  }, [page])

  // The open tab or section was turned off (an import or reset): show the default tab.
  useEffect(() => {
    if (!pageShown(page, app.settings)) onPage(DEFAULT_PAGE)
  }, [page, app.settings])

  // A new tab starts at the top, a section link at its section; a search jump scrolls to its row,
  // focuses its control and highlights it briefly. Rows are looked up inside their section, since
  // two sections of one tab can have rows with the same label.
  useEffect(() => {
    const box = content.current
    if (!box || !target) return
    const scope = target.section ? box.querySelector<HTMLElement>(`[data-section="${CSS.escape(target.section)}"]`) : null
    if (scope instanceof HTMLDetailsElement) scope.open = true
    if (!target.rows.length) {
      if (scope && tab.sections.length > 1) scope.scrollIntoView({ block: 'start' })
      else box.scrollTop = 0
      return
    }
    // A row is labelled in the current language, or keeps an English `data-row`.
    const row = target.rows.map((r) => (scope ?? box).querySelector<HTMLElement>(`[data-row="${CSS.escape(r)}"]`)).find((el) => el)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    // What a closed line just unfolded has its place only once it has been drawn.
    if (scope instanceof HTMLDetailsElement) setTimeout(() => row.scrollIntoView({ block: 'center' }), 60)
    row.classList.add('flash')
    row.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true })
    const timer = setTimeout(() => row.classList.remove('flash'), 1600)
    return () => (clearTimeout(timer), row.classList.remove('flash'))
  }, [target])

  const onTabsKey = (e: ReactKeyboardEvent) => {
    const i = tabs.findIndex((tb) => tb.id === (e.target as HTMLElement).dataset.id)
    if (i < 0) return
    const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (to == null) return
    e.preventDefault()
    items.current.get(tabs[Math.max(0, Math.min(tabs.length - 1, to))].id)?.focus()
  }

  const hits = useMemo(() => searchSettings(query, lang, 12, app.settings), [query, lang, app.settings])
  const jump = (hit: SearchHit) => {
    setQuery('')
    setActive(0)
    open(hit.sectionId || hit.tabId, hit.rows)
  }

  const onSearchKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') (e.preventDefault(), setActive((a) => Math.min(a + 1, hits.length - 1)))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)))
    else if (e.key === 'Enter' && hits[active]) (e.preventDefault(), jump(hits[active]))
  }

  /** Esc, search and close keys, wherever the focus is. Dialogs opened from a page handle their own keys. */
  const commandKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector('.overlay')) return
    if (e.key === 'Escape') {
      if (query) {
        setQuery('')
        search.current?.focus()
      } else close()
    } else if (matchesShortcut(e, app.settings, 'modelPicker', mac)) {
      search.current?.focus()
      search.current?.select()
    } else if (matchesShortcut(e, app.settings, 'settings', mac)) close()
    else return
    e.preventDefault()
    // App opens Settings on the same keys.
    e.stopImmediatePropagation()
  }
  const commandRef = useRef(commandKey)
  commandRef.current = commandKey
  useEffect(() => {
    const onDocKey = (e: KeyboardEvent) => commandRef.current(e)
    document.addEventListener('keydown', onDocKey)
    return () => document.removeEventListener('keydown', onDocKey)
  }, [])

  const importFile = () =>
    confirm(t('settings.importConfirm')) &&
    api.settings.import().then((s) => {
      if (!s) return
      onState(s)
      setNotice({ ok: true, text: t('settings.imported') })
    }, fail)
  const exportFile = () => api.settings.export().then((ok) => ok && setNotice({ ok: true, text: t('settings.exported') }), fail)
  const reset = () => {
    if (!confirm(t('settings.resetConfirm'))) return
    api.settings.reset().then((s) => (onState(s), setNotice({ ok: true, text: t('settings.resetDone') })), fail)
  }

  const props: PageProps = { app, save, onState, onError: fail, go: open, update, close, editBot: onEditBot }
  const searchKeys = formatCombo(shortcutFor(app.settings, 'modelPicker'), mac)
  const listOpen = query.trim() !== ''

  return (
    <>
      <nav className="sidebar so-side" aria-label={t('settings.title')}>
        <div className="side-head">
          <h1 className="side-title">{t('settings.title')}</h1>
          <button className="side-act so-close" aria-label={t('settings.close')} title={t('settings.closeTitle')} onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="side-search">
          <Icon name="search" />
          <input
            ref={search}
            type="text"
            role="combobox"
            aria-label={t('settings.searchLabel')}
            aria-expanded={listOpen}
            aria-controls="so-results"
            aria-autocomplete="list"
            aria-activedescendant={listOpen && hits[active] ? `so-hit-${active}` : undefined}
            placeholder={t('settings.searchPlaceholder')}
            value={query}
            onChange={(e) => (setQuery(e.target.value), setActive(0))}
            onKeyDown={onSearchKey}
          />
          {!query && <kbd aria-hidden>{searchKeys}</kbd>}
        </div>
        {listOpen ? (
          <ul className="side-scroll so-results" id="so-results" role="listbox" aria-label={t('settings.searchResults')}>
            {hits.map((h, i) => (
              <li key={`${h.tabId}:${h.sectionId}:${h.rows[0] ?? ''}`} id={`so-hit-${i}`} role="option" aria-selected={i === active} className={i === active ? 'sel' : ''} onMouseEnter={() => setActive(i)} onMouseDown={(e) => (e.preventDefault(), jump(h))}>
                <span>{h.label}</span>
                <span className="muted small">{h.where}</span>
              </li>
            ))}
            {!hits.length && <li className="muted small so-empty">{t('settings.searchNone', { query: query.trim() })}</li>}
          </ul>
        ) : (
          <ul className="side-scroll so-tree" onKeyDown={onTabsKey}>
            {tabs.map((tb) => (
              <li key={tb.id}>
                <button
                  ref={(el) => void (el ? items.current.set(tb.id, el) : items.current.delete(tb.id))}
                  data-id={tb.id}
                  className={`so-row ${tb.id === tab.id ? 'current' : ''}`}
                  aria-current={tb.id === tab.id ? 'page' : undefined}
                  onClick={() => open(tb.id)}
                >
                  <Icon name={tb.icon} size={20} />
                  <span className="so-label">
                    <b>{t(tb.label)}</b>
                    <span className="muted small">{t(tb.summary)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="so-side-foot">
          <button className="icon-btn" aria-label={t('settings.importLabel')} title={t('settings.importTitle')} onClick={importFile}>
            <Icon name="download" size={17} />
            <span aria-hidden>{t('settings.foot.import')}</span>
          </button>
          <button className="icon-btn" aria-label={t('settings.exportLabel')} title={t('settings.exportTitle')} onClick={exportFile}>
            <Icon name="upload" size={17} />
            <span aria-hidden>{t('settings.foot.export')}</span>
          </button>
          <button className="icon-btn" aria-label={t('settings.resetLabel')} title={t('settings.resetTitle')} onClick={reset}>
            <Icon name="reset" size={17} />
            <span aria-hidden>{t('settings.foot.reset')}</span>
          </button>
        </div>
      </nav>
      <main className="main so">
        <div className="so-content" ref={content} role="region" aria-labelledby="so-page-title">
          <div className="page-drag" />
          <div className="so-page" key={tab.id}>
            <h2 id="so-page-title">{t(tab.label)}</h2>
            {tab.sections.length > 1 && (
              <nav className="so-toc" aria-label={t('settings.sectionsIn', { tab: t(tab.label) })}>
                {tab.sections.filter((p) => !p.closed).map((p) => (
                  <button key={p.id} className="so-toc-link" onClick={() => open(p.id)}>
                    {t(p.label)}
                  </button>
                ))}
              </nav>
            )}
            {notice && (
              <div className={`so-notice ${notice.ok ? 'ok' : 'error'}`} role={notice.ok ? 'status' : 'alert'}>
                <span>{notice.text}</span>
                <button className="notice-close" aria-label={t('settings.dismiss')} onClick={() => setNotice(null)}>
                  ×
                </button>
              </div>
            )}
            {tab.sections.map((p) => {
              const Page = p.page
              if (tab.sections.length === 1)
                return (
                  <div key={p.id} data-section={p.id}>
                    <Page {...props} />
                  </div>
                )
              if (p.closed)
                return (
                  <details key={p.id} className="so-extras" data-section={p.id}>
                    <summary>{t(p.label)}</summary>
                    <Page {...props} />
                  </details>
                )
              return (
                <section key={p.id} className="so-part" data-section={p.id} aria-labelledby={`so-part-${p.id}`}>
                  <header className="so-part-head">
                    <h3 id={`so-part-${p.id}`}>{t(p.label)}</h3>
                    {p.note && <p className="muted small">{t(p.note)}</p>}
                  </header>
                  <Page {...props} />
                </section>
              )
            })}
          </div>
        </div>
      </main>
    </>
  )
}
