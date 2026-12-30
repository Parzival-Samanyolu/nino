import { castOf, ROLES } from '../../../lib/cast'
import { CharacterPicker } from '../../CharacterPicker'
import { useState } from 'react'
import { LANGS, LANGUAGE_NAMES } from '@harness/core/i18n'
import type { MessageKey } from '../../../../../shared/i18n/catalog'
import { useSystemLang, useT } from '../../../lib/i18n'
import { FIXED_SHORTCUTS, SHORTCUTS, comboFromEvent, comboProblem, formatCombo, isMac, shortcutFor, type ShortcutId } from '../../../lib/shortcuts'
import { ListField, Row, Section, Segmented, Select, Slider, TextField, Toggle } from '../../fields'
import { LayoutPicker, withLayout } from '../../LayoutPicker'
import { ThemePicker } from '../../ThemePicker'
import type { PageProps } from '../common'
import { promptStyles } from './model'

export function ChatPage({ app, save }: PageProps) {
  const { t } = useT()
  const a = app.settings.appearance
  const mod = app.platform === 'darwin' ? '⌘Enter' : 'Ctrl+Enter'
  return (
    <Section>
      <Row label={t('settings.chat.enterSends')} hint={t('settings.chat.enterSendsHint', { keys: mod })}>
        <Toggle label={t('settings.chat.enterSends')} value={a.sendWithEnter} onChange={(v) => save((s) => ((s.appearance.sendWithEnter = v), s))} />
      </Row>
      <Row label={t('settings.chat.showReasoning')}>
        <Toggle label={t('settings.chat.showReasoning')} value={a.showReasoning} onChange={(v) => save((s) => ((s.appearance.showReasoning = v), s))} />
      </Row>
      <Row label={t('settings.chat.quickReplies')} hint={t('settings.chat.quickRepliesHint')}>
        <Toggle label={t('settings.chat.quickReplies')} value={a.quickReplies} onChange={(v) => save((s) => ((s.appearance.quickReplies = v), s))} />
      </Row>
      <Row label={t('settings.chat.expandTools')} hint={t('settings.chat.expandToolsHint')}>
        <Toggle label={t('settings.chat.expandTools')} value={a.expandToolCalls} onChange={(v) => save((s) => ((s.appearance.expandToolCalls = v), s))} />
      </Row>
    </Section>
  )
}

/** Custom instructions and the system prompt (Agent tab). */
export function InstructionsPage({ app, save }: PageProps) {
  const { t } = useT()
  const g = app.settings.agent
  return (
    <Section>
      <Row label={t('settings.instructions.custom')} hint={t('settings.instructions.customHint')} wide>
        <TextField
          label={t('settings.instructions.custom')}
          multiline
          rows={5}
          value={g.customInstructions}
          placeholder={t('settings.instructions.customPlaceholder')}
          onChange={(v) => save((s) => ((s.agent.customInstructions = v), s))}
        />
      </Row>
      <Row label={t('settings.instructions.systemPrompt')} hint={t('settings.instructions.systemPromptHint')}>
        <Select
          label={t('settings.instructions.systemPrompt')}
          value={g.promptStyle}
          options={promptStyles(t) as { value: typeof g.promptStyle; label: string }[]}
          onChange={(v) => save((s) => ((s.agent.promptStyle = v), s))}
        />
      </Row>
      <Row label={t('settings.instructions.override')} hint={t('settings.instructions.overrideHint')} wide>
        <TextField
          label={t('settings.instructions.override')}
          multiline
          mono
          rows={6}
          value={g.systemPromptOverride}
          placeholder={t('settings.instructions.overridePlaceholder')}
          onChange={(v) => save((s) => ((s.agent.systemPromptOverride = v), s))}
        />
      </Row>
    </Section>
  )
}

const SIZES = { small: 13, medium: 14, large: 16 } as const
type Size = keyof typeof SIZES | 'custom'

export function AppearancePage({ app, save, onState, onError }: PageProps) {
  const a = app.settings.appearance
  const { t } = useT()
  // Each language is named in itself; "Match computer" names the one it resolves to now.
  const systemLang = useSystemLang()
  const languages = [
    { value: 'system' as const, label: t('settings.general.languageSystem', { lang: LANGUAGE_NAMES[systemLang] }) },
    ...LANGS.map((l) => ({ value: l, label: LANGUAGE_NAMES[l] })),
  ]
  const named = (Object.keys(SIZES) as (keyof typeof SIZES)[]).find((k) => SIZES[k] === a.fontSize)
  const [custom, setCustom] = useState(!named)
  const size: Size = custom || !named ? 'custom' : named
  return (
    <>
      <Section title={t('settings.general.theme')}>
        <ThemePicker value={a.theme} onChange={(v) => save((s) => ((s.appearance.theme = v), s))} mode={a.themeMode} onMode={(v) => save((s) => ((s.appearance.themeMode = v), s))} onState={onState} onError={onError} />
      </Section>
      <Section title={t('shell.look.text')}>
        <Row label={t('settings.general.language')} search="Language">
          <Select label={t('settings.general.language')} value={a.language} options={languages} onChange={(v) => save((s) => ((s.appearance.language = v), s))} />
        </Row>
        <Row label={t('settings.general.fontSize')} hint={t('shell.look.fontHint')}>
          <Segmented
            label={t('settings.general.fontSize')}
            value={size}
            options={[
              { value: 'small', label: t('shell.look.small') },
              { value: 'medium', label: t('shell.look.medium') },
              { value: 'large', label: t('shell.look.large') },
              { value: 'custom', label: t('shell.look.custom') },
            ]}
            onChange={(v) => {
              setCustom(v === 'custom')
              if (v !== 'custom') save((s) => ((s.appearance.fontSize = SIZES[v]), s))
            }}
          />
          {size === 'custom' && <Slider label={t('settings.general.fontSize')} value={a.fontSize} min={11} max={20} step={1} format={(v) => `${v}px`} onChange={(v) => save((s) => ((s.appearance.fontSize = v), s))} />}
        </Row>
        <Row label={t('settings.general.density')} hint={t('shell.look.densityHint')}>
          <Segmented
            label={t('settings.general.density')}
            value={a.density}
            options={[
              { value: 'comfortable', label: t('settings.general.densityComfortable') },
              { value: 'compact', label: t('settings.general.densityCompact') },
            ]}
            onChange={(v) => save((s) => ((s.appearance.density = v), s))}
          />
        </Row>
        <Row label={t('settings.general.uiFont')} hint={t('settings.general.uiFontHint')} labelFor="ui-font">
          <TextField id="ui-font" value={a.fontFamily} placeholder={t('settings.general.uiFontPlaceholder')} onChange={(v) => save((s) => ((s.appearance.fontFamily = v.trim()), s))} />
        </Row>
        <Row label={t('settings.general.codeFont')} hint={t('settings.general.codeFontHint')} labelFor="code-font">
          <TextField id="code-font" mono value={a.codeFontFamily} onChange={(v) => save((s) => ((s.appearance.codeFontFamily = v), s))} />
        </Row>
        <Row label={t('settings.general.layout')} hint={t('settings.general.layoutHint')} wide>
          <LayoutPicker value={a.layout} onChange={(v) => v !== a.layout && save((s) => withLayout(s, v))} />
        </Row>
      </Section>
      <Section title={t('shell.look.motion')}>
        <Row label={t('shell.look.motion')}>
          <Toggle label={t('shell.look.motion')} value={a.motion} onChange={(v) => save((s) => ((s.appearance.motion = v), s))} />
        </Row>
      </Section>
      <Section title={t('shell.look.faces', { nino: ROLES.nino.name, helper: ROLES.ali.name })}>
        <Row label={t('shell.look.character')} hint={t('shell.look.characterHint', { main: castOf(a.character).main.name, helper: castOf(a.character).helper.name })} wide>
          <CharacterPicker value={a.character} onChange={(v) => save((s) => ((s.appearance.character = v), s))} />
        </Row>
        <Row label={t('shell.look.move')}>
          <Toggle label={t('shell.look.move')} value={a.nino.move} onChange={(v) => save((s) => ((s.appearance.nino.move = v), s))} />
        </Row>
        <Row label={t('shell.look.show')} hint={t('shell.look.showHint', { helper: castOf(a.character).helper.name })}>
          <Toggle label={t('shell.look.show')} value={a.nino.show} onChange={(v) => save((s) => ((s.appearance.nino.show = v), s))} />
        </Row>
      </Section>
      <Section title={t('shell.look.code')}>
        <Row label={t('shell.look.diff')} hint={t('shell.look.diffHint')}>
          <Toggle label={t('shell.look.diff')} value={a.diffColors} onChange={(v) => save((s) => ((s.appearance.diffColors = v), s))} />
        </Row>
      </Section>
    </>
  )
}

/** What the agent reads from a project's code folder. The projects themselves are in the sidebar. */
export function WorkspacePage({ app, save }: PageProps) {
  const { t } = useT()
  return (
    <Section>
      <Row label={t('settings.workspace.instructionFiles')} hint={t('settings.workspace.instructionFilesHint')} wide>
        <ListField label={t('settings.workspace.instructionFiles')} value={app.settings.agent.projectInstructionFiles} placeholder="AGENTS.md" onChange={(v) => save((s) => ((s.agent.projectInstructionFiles = v), s))} />
      </Row>
      <Row label={t('settings.workspace.loadProjectCode')} hint={t('settings.workspace.loadProjectCodeHint')}>
        <Toggle label={t('settings.workspace.loadProjectCode')} value={app.settings.tools.loadProjectExtensions} onChange={(v) => save((s) => ((s.tools.loadProjectExtensions = v), s))} />
      </Row>
    </Section>
  )
}

export function NotificationsPage({ app, save }: PageProps) {
  const { t } = useT()
  const a = app.settings.app
  const n = a.notify
  const set = (k: keyof typeof n) => (v: boolean) => save((s) => ((s.app.notify[k] = v), s))
  return (
    <>
      <Section>
        <Row label={t('settings.notify.notifyMe')} hint={t('settings.notify.notifyMeHint')}>
          <Toggle label={t('settings.notify.notifyMe')} value={a.notifications} onChange={(v) => save((s) => ((s.app.notifications = v), s))} />
        </Row>
        <Row label={t('settings.notify.quiet')} hint={t('settings.notify.quietHint')}>
          <div className="inline">
            {a.quietHours.enabled && (
              <>
                <input type="time" aria-label={t('settings.notify.quietFrom')} value={a.quietHours.from} onChange={(e) => e.target.value && save((s) => ((s.app.quietHours.from = e.target.value), s))} />
                <span aria-hidden>–</span>
                <input type="time" aria-label={t('settings.notify.quietTo')} value={a.quietHours.to} onChange={(e) => e.target.value && save((s) => ((s.app.quietHours.to = e.target.value), s))} />
              </>
            )}
            <Toggle label={t('settings.notify.quiet')} value={a.quietHours.enabled} onChange={(v) => save((s) => ((s.app.quietHours.enabled = v), s))} />
          </div>
        </Row>
      </Section>
      <Section title={t('settings.notify.whenChat')}>
        <Row label={t('settings.notify.finishes')}>
          <Toggle label={t('settings.notify.finishesToggle')} value={n.finished} onChange={set('finished')} />
        </Row>
        <Row label={t('settings.notify.stopsEarly')} hint={t('settings.notify.stopsEarlyHint')}>
          <Toggle label={t('settings.notify.stopsEarlyToggle')} value={n.failed} onChange={set('failed')} />
        </Row>
        <Row label={t('settings.notify.needsApproval')}>
          <Toggle label={t('settings.notify.needsApprovalToggle')} value={n.approval} onChange={set('approval')} />
        </Row>
        <Row label={t('settings.notify.hasQuestion')}>
          <Toggle label={t('settings.notify.hasQuestionToggle')} value={n.question} onChange={set('question')} />
        </Row>
      </Section>
    </>
  )
}

/** A rebindable shortcut's name in the catalogue (also its search row). */
export const shortcutLabel = (id: ShortcutId): MessageKey => `settings.shortcuts.${id}`
/** Only where the name doesn't say it all. */
const SHORTCUT_HELP: Partial<Record<ShortcutId, MessageKey>> = { modelPicker: 'settings.shortcuts.modelPickerHelp', undoTurn: 'settings.shortcuts.undoTurnHelp' }

export function ShortcutsPage({ app, save }: PageProps) {
  const { t } = useT()
  const mac = isMac(app.platform)
  const quick = app.settings.app.quickEntry
  const [recording, setRecording] = useState<ShortcutId | 'quick' | null>(null)
  const [problem, setProblem] = useState<{ id: ShortcutId | 'quick'; text: string } | null>(null)
  const record = (id: ShortcutId | 'quick') => (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') return (setRecording(null), setProblem(null))
    const combo = comboFromEvent(e.nativeEvent, mac)
    if (!combo) return
    const why = comboProblem(combo, id, app.settings)
    if (why) {
      const keys = formatCombo(combo, mac)
      const text =
        why.kind === 'taken'
          ? t('settings.shortcuts.problemTaken', { keys, name: t(shortcutLabel(why.by)) })
          : t(why.kind === 'reserved' ? 'settings.shortcuts.problemReserved' : 'settings.shortcuts.problemNoModifier', { keys })
      return setProblem({ id, text })
    }
    setProblem(null)
    setRecording(null)
    if (id === 'quick') return save((s) => ((s.app.quickEntry.shortcut = combo), s))
    const def = SHORTCUTS.find((s) => s.id === id)!.combo
    save((s) => {
      if (combo === def) delete s.shortcuts[id]
      else s.shortcuts[id] = combo
      return s
    })
  }
  const taken = quick.enabled && app.quickEntryTaken
  return (
    <>
      <Section title={t('settings.quick.title')}>
        <Row label={t('settings.quick.entry')} hint={problem?.id === 'quick' ? <span className="warn">{problem.text}</span> : taken ? <span className="warn">{t('settings.quick.taken', { keys: formatCombo(quick.shortcut, mac) })}</span> : t('settings.quick.hint')}>
          <div className="inline">
            {quick.enabled && (
              <button
                className={`btn kbd-btn ${recording === 'quick' ? 'recording' : ''}`}
                aria-label={recording === 'quick' ? t('settings.shortcuts.pressFor', { name: t('settings.quick.entry') }) : t('settings.shortcuts.change', { name: t('settings.quick.entry'), keys: formatCombo(quick.shortcut, mac) })}
                onClick={() => (setRecording(recording === 'quick' ? null : 'quick'), setProblem(null))}
                onKeyDown={recording === 'quick' ? record('quick') : undefined}
                onBlur={() => recording === 'quick' && setRecording(null)}
              >
                {recording === 'quick' ? t('settings.shortcuts.pressKeys') : <kbd>{formatCombo(quick.shortcut, mac)}</kbd>}
              </button>
            )}
            <Toggle label={t('settings.quick.entry')} value={quick.enabled} onChange={(v) => save((s) => ((s.app.quickEntry.enabled = v), s))} />
          </div>
        </Row>
      </Section>
      <Section title={t('settings.shortcuts.changeable')} description={t('settings.shortcuts.changeableDesc')}>
        {SHORTCUTS.map((sc) => {
          const combo = shortcutFor(app.settings, sc.id)
          const changed = !!app.settings.shortcuts[sc.id]
          const live = recording === sc.id
          const name = t(shortcutLabel(sc.id))
          return (
            <Row key={sc.id} label={name} hint={problem?.id === sc.id ? <span className="warn">{problem.text}</span> : SHORTCUT_HELP[sc.id] && t(SHORTCUT_HELP[sc.id]!)}>
              <div className="inline">
                <button
                  className={`btn kbd-btn ${live ? 'recording' : ''}`}
                  aria-label={live ? t('settings.shortcuts.pressFor', { name }) : t('settings.shortcuts.change', { name, keys: formatCombo(combo, mac) })}
                  onClick={() => (setRecording(live ? null : sc.id), setProblem(null))}
                  onKeyDown={live ? record(sc.id) : undefined}
                  onBlur={() => live && setRecording(null)}
                >
                  {live ? t('settings.shortcuts.pressKeys') : <kbd>{formatCombo(combo, mac)}</kbd>}
                </button>
                {changed && (
                  <button className="link small" onClick={() => save((s) => (delete s.shortcuts[sc.id], s))}>
                    {t('common.default')}
                  </button>
                )}
              </div>
            </Row>
          )
        })}
      </Section>
      <Section title={t('settings.shortcuts.fixed')}>
        {FIXED_SHORTCUTS.map((f) => (
          <Row key={f.combo} label={t(f.label)}>
            <kbd>{formatCombo(f.combo, mac)}</kbd>
          </Row>
        ))}
      </Section>
    </>
  )
}
