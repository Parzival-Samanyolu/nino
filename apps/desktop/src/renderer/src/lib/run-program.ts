/** Opens a maker's own terminal program (by id, core's TERMINAL_PROGRAMS) in Nino's terminal, from any screen. */
type Listener = (programId: string) => void
let listener: Listener | null = null

export const runProgram = (programId: string) => listener?.(programId)

/** The window listens while it is up. Returns how to stop. */
export function onRunProgram(fn: Listener): () => void {
  listener = fn
  return () => void (listener === fn && (listener = null))
}
