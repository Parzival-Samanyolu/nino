import type { MediaKind } from '../../../../../shared/ipc'
import type { MessageKey } from '../../../../../shared/i18n/catalog'
import { api } from '../../../lib/api'
import { useT } from '../../../lib/i18n'
import { useMediaOptions, useMediaWords } from '../../../lib/media'
import { NumberField, Row, Section, Select, TextField, Toggle } from '../../fields'
import { ElevenLabsButton } from '../../media/Connect'
import type { PageProps } from '../common'

const ROWS: { kind: MediaKind; label: MessageKey }[] = [
  { kind: 'image', label: 'settings.media.image' },
  { kind: 'speech', label: 'settings.media.speech' },
  { kind: 'video', label: 'settings.media.video' },
  { kind: 'music', label: 'settings.media.music' },
  { kind: 'sound', label: 'settings.media.sound' },
]

/** Settings › Tools › Media: whether chats may make media, the accounts and models that make it, and where files go. */
export function MediaPage({ app, save, go, onError }: PageProps) {
  const { t } = useT()
  const words = useMediaWords()
  const options = useMediaOptions(onError)
  const m = app.settings.media
  const gemini = app.plans.find((p) => p.id === 'antigravity')

  const modelRow = ({ kind, label }: (typeof ROWS)[number]) => {
    const makers = (options?.sources ?? []).flatMap((s) => s.models.filter((x) => x.kinds.includes(kind)).map((model) => ({ s, model })))
    const chosen = m[kind]
    const used = options?.use[kind]
    const auto = makers.find((x) => !chosen && x.s.id === used?.providerId && x.model.id === used.model) ?? makers[0]
    const name = (x: (typeof makers)[number]) => (x.s.name === x.model.name ? x.s.name : `${x.s.name} · ${x.model.name}`)
    const list = [{ value: '', label: auto ? t('settings.media.auto', { name: name(auto) }) : t('settings.media.none') }, ...makers.map((x) => ({ value: `${x.s.id}\n${x.model.id}`, label: `${name(x)} (${words.unit(x.s, x.model, m.quality)})` }))]
    const value = chosen ? `${chosen.providerId}\n${chosen.modelId}` : ''
    // A model typed into the settings file, or one whose key is gone, stays shown.
    if (chosen && !list.some((o) => o.value === value)) list.push({ value, label: `${chosen.providerId} · ${chosen.modelId}` })
    return (
      <Row key={kind} label={t(label)}>
        <Select
          label={t(label)}
          value={value}
          options={list}
          onChange={(v) =>
            save((s) => {
              const [providerId, modelId] = v.split('\n')
              s.media[kind] = v ? { providerId, modelId } : null
              if (kind === 'image') s.media.edit = null
              return s
            })
          }
        />
      </Row>
    )
  }

  return (
    <>
      <Section>
        <Row label={t('settings.media.enabled')} hint={t('settings.media.enabledHint')}>
          <Toggle label={t('settings.media.enabled')} value={m.enabled} onChange={(x) => save((s) => ((s.media.enabled = x), s))} />
        </Row>
        <Row label={t('settings.media.folder')} hint={t('settings.media.folderHint')}>
          <TextField label={t('settings.media.folder')} mono value={m.folder} placeholder="media" onChange={(x) => save((s) => ((s.media.folder = x.trim() || 'media'), s))} />
        </Row>
      </Section>
      <Section title={t('settings.media.accounts')}>
        {gemini && (
          <Row label={t('media.place.gemini')} hint={t('media.pays.plan')} search="">
            <button className="btn" onClick={() => go('providers.accounts')}>
              {app.ready.antigravity ? t('settings.media.connected') : t('media.connect')}
            </button>
          </Row>
        )}
        <Row label={t('media.place.openrouter')} hint={t('media.pays.each')} search="">
          <button className="btn" onClick={() => go('providers.keys')}>
            {app.ready.openrouter ? t('settings.media.connected') : t('media.addKey')}
          </button>
        </Row>
        {options && (
          <Row label={t('media.place.elevenlabs')} hint={t('media.pays.credits')} search="">
            <div className="md-account">
              {options.elevenLabs.state === 'ready' ? (
                <button className="btn" onClick={() => void api.media.disconnectElevenLabs().catch(onError)}>
                  {t('settings.media.signOut')}
                </button>
              ) : (
                <ElevenLabsButton options={options} onError={onError} />
              )}
            </div>
          </Row>
        )}
      </Section>
      <Section title={t('settings.media.models')}>{ROWS.map(modelRow)}</Section>
      <Section title={t('settings.media.defaults')}>
        <Row label={t('settings.media.quality')} hint={t('settings.media.qualityHint')}>
          <Select
            label={t('settings.media.quality')}
            value={m.quality}
            options={[
              { value: 'low', label: t('media.quality.low') },
              { value: 'medium', label: t('media.quality.medium') },
              { value: 'high', label: t('media.quality.high') },
            ]}
            onChange={(x) => save((s) => ((s.media.quality = x), s))}
          />
        </Row>
        <Row label={t('settings.media.videoSeconds')} hint={t('settings.media.videoSecondsHint')}>
          <NumberField label={t('settings.media.videoSeconds')} value={m.videoSeconds} min={4} max={12} step={1} suffix="s" onChange={(x) => x != null && save((s) => ((s.media.videoSeconds = x), s))} />
        </Row>
      </Section>
    </>
  )
}
