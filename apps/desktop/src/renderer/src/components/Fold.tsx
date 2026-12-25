import { useRef, useState, type ReactNode } from 'react'

/** Folds its content open and shut. Content that starts open just shows; closed content isn't kept. */
export function Fold({ open, children, className = '' }: { open: boolean; children: ReactNode; className?: string }) {
  const [shown, setShown] = useState(open)
  const [moved, setMoved] = useState(false)
  const was = useRef(open)
  if (was.current !== open) {
    was.current = open
    if (!moved) setMoved(true)
    if (open) setShown(true)
  }
  if (!open && !shown) return null
  return (
    <div
      className={`fold ${moved ? 'moves' : ''} ${className}`}
      data-open={open}
      inert={!open}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !open) setShown(false)
      }}
    >
      <div>{children}</div>
    </div>
  )
}
