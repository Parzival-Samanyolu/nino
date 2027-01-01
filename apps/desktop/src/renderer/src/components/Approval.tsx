import { ASK_REASON } from '@harness/core/ask-reasons'
import { useEffect, useRef, useState } from 'react'
import type { PermissionAnswer, PermissionRequest } from '../../../shared/ipc'
import { useT } from '../lib/i18n'
import { AutomationPreview } from './AutomationCard'
import { focusQuietly } from '../lib/focus'
import { rich } from '../lib/rich'
import { MEDIA_TOOL_KIND } from '@harness/core/media'
import type { MessageKey } from '../../../shared/i18n/catalog'
import { areaOf, useMediaWords } from '../lib/media'
import { skillName } from '../lib/skills'

/** Reasons that only repeat what the title says; the others (outside the folder, can't be undone) show. */
const PLAIN: ReadonlySet<string> = new Set(Object.values(ASK_REASON))

interface Props {
  request: PermissionRequest
  /** Who asks: Nino, a helper of hers, or the bot whose chat this is. */
  who: string
  onAnswer: (a: PermissionAnswer) => void
  /** Leaves the keyboard where it is: something beside the chat asks. */
  keepFocus?: boolean
}

/**
 * Inline approval, shown inside the tool card it's about so the chat and diff stay visible.
 * Keys: Enter allows once, Shift+Enter allows for the session, Esc denies (handled in App).
 */
export function Approval({ request, who, onAnswer, keepFocus }: Props) {
  const { t } = useT()
  const words = useMediaWords()
  const [note, setNote] = useState('')
  const [noting, setNoting] = useState(false)
  const allowRef = useRef<HTMLButtonElement>(null)
  const input = request.input as Record<string, unknown>

  useEffect(() => {
    // No scrolling: the chat follows new output only while pinned to the bottom, and leaves a reader's place alone.
    if (!keepFocus) focusQuietly(allowRef.current)
    // Only when it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const deny = () => onAnswer({ type: 'deny', feedback: note.trim() || undefined })
  // Destructive commands come without a rule to remember: they can only be allowed once.
  const oneTime = !request.suggestedRule
  const bash = request.tool === 'bash'
  // A helper's card already names him and his job.
  /** Another program asks, by its own rules (`request.by`); its maker keeps what you always allow. */
  const by = request.by
  const why = !by && request.callId.includes('/') ? request.reason.replace(/^Subagent ".*?": /s, '') : request.reason

  // One line, with nothing to weigh: a skill she would like to learn for this.
  if (request.tool === 'learn_skill')
    return (
      <div className="approval learn-ask" role="group" aria-label={t('skills.learn.ask', { skill: skillName(t, request.subject) })}>
        <span className="learn-q">{rich(t('skills.learn.ask'), { skill: <b>{skillName(t, request.subject)}</b> })}</span>
        <button className="btn ghost" title="Esc" onClick={() => onAnswer({ type: 'deny' })}>
          {t('skills.learn.no')}
        </button>
        <button ref={allowRef} className="btn primary" title="↵" onClick={() => onAnswer({ type: 'allow' })}>
          {t('skills.learn.yes')}
        </button>
      </div>
    )

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && e.shiftKey && !oneTime) {
      e.preventDefault()
      onAnswer({ type: 'allowAlways' })
    }
  }

  return (
    <div className={`approval${oneTime && !/_automation$/.test(request.tool) && !request.media ? ' destructive' : ''}`} role="group" aria-label={t('chat.approval.group', { tool: request.tool })} onKeyDown={onKeyDown}>
      <div className="approval-top">
        <div className="approval-q">
          <b>{wants(t, who, request)}</b>
          {bash && <code className="approval-cmd">{String(input.command)}</code>}
        </div>
        <div className="approval-actions">
          <button className="btn" title="Esc" onClick={deny}>
            {note.trim() ? t('chat.approval.denyNote') : t('common.deny')}
          </button>
          {!oneTime && (
            <button className="btn" title="⇧↵" onClick={() => onAnswer({ type: 'allowAlways' })}>
              {t('shell.approval.always')}
            </button>
          )}
          <button ref={allowRef} className="btn primary" title="↵" onClick={() => onAnswer({ type: 'allow' })}>
            {t(request.tool === 'set_automation' ? 'auto.ask.yes' : request.tool === 'remove_automation' ? 'common.remove' : 'common.allow')}
          </button>
        </div>
      </div>
      {request.media ? <p className="approval-why">{request.media.model === request.media.source ? request.media.model : `${request.media.source} · ${request.media.model}`} · <b>{words.ask(request.media)}</b></p> : !PLAIN.has(why) && <p className="approval-why">{request.tool === 'set_automation' || request.tool === 'remove_automation' ? t('auto.ask.why') : why}</p>}
      {!bash && <Preview tool={request.tool} input={input} subject={request.subject} />}
      <div className="approval-foot muted small">
        {!oneTime && <span>{by ? t('shell.approval.alwaysBy', { name: by, rule: request.suggestedRule }) : rich(t('shell.approval.alwaysCovers'), { rule: request.tool in MEDIA_TOOL_KIND ? <b>{t(`media.area.${areaOf(MEDIA_TOOL_KIND[request.tool])}` as MessageKey)}</b> : <code>{request.suggestedRule}</code> })}</span>}
        {!noting && !by && (
          <button className="link small" onClick={() => setNoting(true)}>
            {t('shell.approval.instead', { name: who })}
          </button>
        )}
      </div>
      {noting && <input
        autoFocus
        className="approval-note"
        value={note}
        aria-label={t('chat.approval.noteLabel')}
        placeholder={t('chat.approval.notePlaceholder')}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            e.stopPropagation()
            deny()
          }
        }}
      />}
    </div>
  )
}

/** "Nino wants to run a command", by the kind of tool. */
function wants(t: ReturnType<typeof useT>['t'], who: string, { tool, subject }: PermissionRequest): string {
  const file = subject.split(/[\\/]/).pop() ?? subject
  if (tool === 'bash') return t('shell.approval.run', { name: who })
  if (tool === 'edit_file' || tool === 'write_file') return t('shell.approval.edit', { name: who, file })
  if (tool === 'read_file') return t('shell.approval.read', { name: who, file })
  if (tool === 'set_automation') return t('auto.ask.set', { name: who })
  if (tool === 'remove_automation') return t('auto.ask.remove', { name: who })
  if (tool in MEDIA_TOOL_KIND) return t(`shell.approval.make.${MEDIA_TOOL_KIND[tool]}` as MessageKey, { name: who })
  return t('shell.approval.use', { name: who, tool })
}

/** The words a picture, voice, video or sound is made from, and what else was asked for. */
function MediaAsk({ input }: { input: Record<string, unknown> }) {
  const { t } = useT()
  const about = [
    typeof input.shape === 'string' && t(`media.shape.${input.shape}` as MessageKey),
    typeof input.seconds === 'number' && t('media.secondsN', { count: input.seconds }),
    typeof input.voice === 'string' && input.voice,
    typeof input.style === 'string' && input.style,
    ...(Array.isArray(input.images) ? input.images : [input.image]).map((f) => typeof f === 'string' && f.split(/[\\/]/).pop()),
  ].filter(Boolean)
  return (
    <div className="approval-preview approval-media">
      <p>{String(input.text ?? input.prompt ?? '')}</p>
      {about.length > 0 && <small className="muted">{about.join(' · ')}</small>}
    </div>
  )
}

/** Lines to show; the newline that ends the last one isn't a line. */
const lines = (x: unknown) => String(x).replace(/\n$/, '').split('\n')

function Preview({ tool, input, subject }: { tool: string; input: Record<string, unknown>; subject: string }) {
  const { t } = useT()
  if (tool === 'edit_file')
    return (
      <pre className="approval-preview diff" aria-label={t('chat.approval.proposed', { file: subject })}
>
        {lines(input.old_string)
          .map((l, i) => (
            <div key={`o${i}`} className="d-del">
              -{l}
            </div>
          ))}
        {lines(input.new_string)
          .map((l, i) => (
            <div key={`n${i}`} className="d-add">
              +{l}
            </div>
          ))}
      </pre>
    )
  if (tool === 'set_automation' || tool === 'remove_automation') return <AutomationPreview input={input} name={subject} />
  if (tool in MEDIA_TOOL_KIND) return <MediaAsk input={input} />
  if (tool === 'write_file') return <pre className="approval-preview">{String(input.content).slice(0, 4000)}</pre>
  // Another program may say all of it in its question.
  if (!Object.keys(input).length) return null
  return <pre className="approval-preview">{JSON.stringify(input, null, 2)}</pre>
}
