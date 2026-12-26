import fs from 'node:fs'
import path from 'node:path'
import type { Session } from './store.js'

// Undoing what a turn changed on disk, whoever ran the turn.

/** Files larger than this aren't kept for undo. */
const MAX_CHECKPOINT_BYTES = 2_000_000

/** Keeps a file's content from before the turn at `at` first touched it. `null`: it didn't exist. */
export function keepForUndo(session: Session, at: number, abs: string, before: string | null): void {
  if (at < 0 || (before !== null && Buffer.byteLength(before) > MAX_CHECKPOINT_BYTES)) return
  const list = (session.checkpoints ??= [])
  let cp = list.find((c) => c.at === at)
  if (!cp) list.push((cp = { at, files: {} }))
  if (!(abs in cp.files)) cp.files[abs] = before
}

/** Puts files back; returns those that could be. */
export function putBack(files: Record<string, string | null>, warn: (text: string) => void): string[] {
  const done: string[] = []
  for (const [file, content] of Object.entries(files)) {
    try {
      if (content === null) fs.rmSync(file, { force: true })
      else {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, content)
      }
      done.push(file)
    } catch (err) {
      warn(`Couldn't restore ${file}: ${(err as Error).message}`)
    }
  }
  return done
}

/**
 * Puts the files a turn changed back the way they were before it (or just `file`). The model is
 * told with the next message. Returns the paths restored.
 */
export function revertTurn(session: Session, at: number, file: string | undefined, warn: (text: string) => void): string[] {
  const cp = session.checkpoints?.find((c) => c.at === at)
  if (!cp) return []
  const files = file ? (file in cp.files ? { [file]: cp.files[file] } : {}) : cp.files
  const restored = putBack(files, warn)
  for (const f of Object.keys(files)) delete cp.files[f]
  if (!Object.keys(cp.files).length) session.checkpoints = session.checkpoints!.filter((c) => c !== cp)
  if (restored.length) {
    const undone = (session.undone ??= [])
    const u = undone.find((x) => x.at === at)
    if (u) u.files = [...new Set([...u.files, ...restored])]
    else undone.push({ at, files: restored })
    const note = `The user reverted your changes to these files; they are back to how they were before that turn:\n${restored.map((f) => `- ${f}`).join('\n')}\nRe-read them before editing.`
    session.pendingNote = [session.pendingNote, note].filter(Boolean).join('\n\n')
  }
  return restored
}

/** Drops the messages from `index` on (to send that one again); with `revert`, what their turns changed is put back. */
export function rewind(session: Session, index: number, revert: boolean, warn: (text: string) => void): void {
  if (revert) for (const c of (session.checkpoints ?? []).filter((x) => x.at >= index).sort((a, b) => b.at - a.at)) putBack(c.files, warn)
  session.checkpoints = (session.checkpoints ?? []).filter((c) => c.at < index)
  if (session.undone) session.undone = session.undone.filter((u) => u.at < index)
  session.messages = session.messages.slice(0, index)
  session.lastPromptTokens = undefined
}
