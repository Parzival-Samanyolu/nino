import { useRef } from 'react'
import { ROLES, type CastId } from '../lib/cast'
import { useT } from '../lib/i18n'
import { Nino } from './Nino'

const IDS = Object.keys(ROLES) as CastId[]

/** Who answers you, and is the logo: arrow keys move the choice, Tab leaves the group. */
export function CharacterPicker({ value, onChange }: { value: CastId; onChange: (id: CastId) => void }) {
  const { t } = useT()
  const refs = useRef<Partial<Record<CastId, HTMLButtonElement | null>>>({})
  const other = IDS.find((id) => id !== value)!
  return (
    <div className="characters" role="radiogroup" aria-label={t('shell.look.character')}>
      {IDS.map((id) => (
        <button
          key={id}
          ref={(el) => {
            refs.current[id] = el
          }}
          type="button"
          role="radio"
          aria-checked={id === value}
          tabIndex={id === value ? 0 : -1}
          className={`character ${id === value ? 'on' : ''}`}
          onClick={() => id !== value && onChange(id)}
          onKeyDown={(e) => {
            if (!/^Arrow/.test(e.key)) return
            e.preventDefault()
            onChange(other)
            refs.current[other]?.focus()
          }}
        >
          <Nino who={ROLES[id].who} size={72} mood={id === value ? 'happy' : 'idle'} />
          <span>{ROLES[id].name}</span>
        </button>
      ))}
    </div>
  )
}
