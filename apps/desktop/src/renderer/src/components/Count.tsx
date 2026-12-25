import type { ReactNode } from 'react'
import { useCount } from '../lib/motion'

/** A number that counts to its new value. `children` turns it into text. */
export function Count({ value, from, children }: { value: number; from?: number; children?: (n: number) => ReactNode }) {
  const n = useCount(value, from)
  return <>{children ? children(n) : n}</>
}
