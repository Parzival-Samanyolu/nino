import { useT } from '../../../lib/i18n'
import { Row, Section, Toggle } from '../../fields'
import type { PageProps } from '../common'

/** Parts most people never need. Off, nothing of them shows anywhere else; what they hold stays. */
export function ExtrasPage({ app, save, go }: PageProps) {
  const { t } = useT()
  const s = app.settings
  const line = (label: string, on: boolean, page: string, set: (next: typeof s, on: boolean) => void) => (
    <Row label={label}>
      <div className="inline">
        {on && (
          <button className="link small" aria-label={`${t('settings.extras.open')}: ${label}`} onClick={() => go(page)}>
            {t('settings.extras.open')}
          </button>
        )}
        <Toggle label={label} value={on} onChange={(v) => save((next) => (set(next, v), next))} />
      </div>
    </Row>
  )
  return (
    <Section>
      {line(t('settings.extras.bots'), s.botOptions.enabled, 'bots', (n, v) => (n.botOptions.enabled = v))}
      {line(t('settings.moa.title'), s.extras.mix, 'model.moa', (n, v) => (n.extras.mix = v))}
      {line(t('settings.section.providers.local'), s.extras.localModels, 'providers.local', (n, v) => (n.extras.localModels = v))}
    </Section>
  )
}
