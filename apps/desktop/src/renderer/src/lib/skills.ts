import { learnable } from '@harness/core/skills'
import type { MessageKey } from '../../../shared/i18n/catalog'
import type { useT } from './i18n'

/** The plain name of a skill she can learn, for the middle of a sentence; the id itself for any other. */
export const skillName = (t: ReturnType<typeof useT>['t'], id: string): string => {
  const l = learnable(id.trim())
  return l ? t(`skills.name.${l.id}` as MessageKey) : id
}
