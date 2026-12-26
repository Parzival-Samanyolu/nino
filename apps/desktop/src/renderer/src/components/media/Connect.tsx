import type { MediaOptions } from '../../../../shared/ipc'
import type { MessageKey } from '../../../../shared/i18n/catalog'
import { api } from '../../lib/api'
import { useT } from '../../lib/i18n'
import type { MediaArea } from '../../lib/media'
import { AppIcon, type AppIconName } from '../icons'
import { ProviderLogo } from '../ProviderLogo'

export type Place = 'antigravity' | 'openrouter' | 'elevenlabs'
/** What each place makes, as the page's areas. */
export const PLACES: { id: Place; name: MessageKey; makes: MediaArea[]; pays: MessageKey; act: MessageKey }[] = [
  { id: 'antigravity', name: 'media.place.gemini', makes: ['pictures'], pays: 'media.pays.plan', act: 'media.connect' },
  { id: 'openrouter', name: 'media.place.openrouter', makes: ['pictures', 'voice', 'video'], pays: 'media.pays.each', act: 'media.addKey' },
  { id: 'elevenlabs', name: 'media.place.elevenlabs', makes: ['voice', 'audio'], pays: 'media.pays.credits', act: 'media.signIn' },
]
export const AREA_ICON: Record<MediaArea, AppIconName> = { pictures: 'media', voice: 'speech', video: 'video', audio: 'music' }

/** Starts connecting one: Google's and OpenRouter's are set up in Settings, ElevenLabs signs in from here. */
export function connect(place: Place, onSettings: (page: string) => void, onError: (e: unknown) => void) {
  if (place === 'elevenlabs') void api.media.connectElevenLabs().catch(onError)
  else onSettings(place === 'antigravity' ? 'providers.accounts' : 'providers.keys')
}

/** What can make this, for someone who has connected nothing that does. */
export function ConnectCards({ area, options, onSettings, onError }: { area: MediaArea; options: MediaOptions; onSettings: (page: string) => void; onError: (e: unknown) => void }) {
  const { t } = useT()
  const keys = area === 'pictures' || area === 'voice' ? 'media.otherKeys' : area === 'video' ? 'media.googleKey' : null
  return (
    <div className="md-first">
      <div className="md-cards">
        {PLACES.filter((p) => p.makes.includes(area)).map((p) => (
          <section className="md-card" key={p.id}>
            <h2>
              <ProviderLogo id={p.id} size={24} />
              {t(p.name)}
            </h2>
            <ul>
              {p.makes.map((m) => (
                <li key={m}>
                  <AppIcon name={AREA_ICON[m]} size={18} />
                  {t(`media.area.${m}`)}
                </li>
              ))}
            </ul>
            <p>{t(p.pays)}</p>
            {p.id === 'elevenlabs' ? (
              <ElevenLabsButton options={options} onError={onError} />
            ) : (
              <button className="btn" onClick={() => connect(p.id, onSettings, onError)}>
                {t(p.act)}
              </button>
            )}
          </section>
        ))}
      </div>
      {keys && (
        <button className="link" onClick={() => onSettings('providers.keys')}>
          {t(keys)}
        </button>
      )}
    </div>
  )
}

/** Sign in to ElevenLabs, or how that stands. */
export function ElevenLabsButton({ options, onError }: { options: Pick<MediaOptions, 'elevenLabs'>; onError: (e: unknown) => void }) {
  const { t } = useT()
  const { state, error } = options.elevenLabs
  return (
    <>
      {error && (
        <p className="md-why danger small" role="alert">
          {error}
        </p>
      )}
      {state === 'signingIn' ? (
        <div className="md-signing" role="status">
          <span>{t('media.signingIn')}</span>
          <button className="btn" onClick={() => void api.media.cancelElevenLabs()}>
            {t('common.cancel')}
          </button>
        </div>
      ) : (
        <button className="btn" disabled={state === 'connecting'} onClick={() => void api.media.connectElevenLabs().catch(onError)}>
          {t(state === 'connecting' ? 'media.connecting' : 'media.signIn')}
        </button>
      )}
    </>
  )
}
