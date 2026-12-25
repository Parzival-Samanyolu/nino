import type { ToolKind } from '../tools/types.js'

/** Why an ordinary call of each kind asks, when nothing about it stands out. */
export const ASK_REASON: Record<ToolKind, string> = {
  read: 'Reads outside the usual rules.',
  edit: 'Modifies files.',
  exec: 'Runs a shell command.',
  network: 'Acts on the web.',
  other: 'Runs a tool that can make changes.',
}
