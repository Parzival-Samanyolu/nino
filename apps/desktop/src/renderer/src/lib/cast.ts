import { createContext, useContext } from 'react'
import type { Settings } from '../../../shared/ipc'
import { ALI } from './ali'
import { NINO, type Character } from './nino'

// Who plays which part. The one you choose in Settings › Appearance answers you and is the app's
// logo; the other does the jobs handed off (subagents). The app itself is always called Nino.

export type CastId = Settings['appearance']['character']

export interface Role {
  id: CastId
  name: string
  who: Character
}

export interface Cast {
  main: Role
  helper: Role
}

export const ROLES: Record<CastId, Role> = {
  nino: { id: 'nino', name: 'Nino', who: NINO },
  ali: { id: 'ali', name: 'Ali', who: ALI },
}

const CASTS: Record<CastId, Cast> = {
  nino: { main: ROLES.nino, helper: ROLES.ali },
  ali: { main: ROLES.ali, helper: ROLES.nino },
}

export const castOf = (id: string | null | undefined): Cast => (id === 'ali' ? CASTS.ali : CASTS.nino)

/** Main passes the choice in the URL, so the loading screen shows it before settings arrive. */
export const CastContext = createContext<Cast>(castOf(typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('face')))
export const useCast = () => useContext(CastContext)
