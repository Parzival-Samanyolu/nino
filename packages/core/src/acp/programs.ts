import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Agents Nino can be the window for. Each is the maker's own program, found on this computer and
// started as published: it signs in, chooses models, runs its own loop and keeps its own rules.
// Nino never sees its sign-in and never calls its maker's servers: a chat on one of its models is
// a chat this program runs from start to end, with its own loop.

export interface AcpProgram {
  id: string
  /** The program's own name, as its maker writes it. */
  name: string
  maker: string
  /** Its command, and what starts its ACP server. */
  command: string
  args: string[]
  /** The maker's page on installing it. */
  installUrl: string
}

export const ACP_PROGRAMS: AcpProgram[] = [
  {
    id: 'antigravity',
    name: 'Antigravity',
    maker: 'Google',
    command: 'agy',
    args: ['acp'],
    installUrl: 'https://antigravity.google/docs/getting-started?tab=cli',
  },
]

/**
 * Programs that keep their own window: Nino opens them in her terminal, unchanged, with their own
 * sign-in and their own approvals. She doesn't read what they show, and they are never a model for her.
 */
export const TERMINAL_PROGRAMS: AcpProgram[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    maker: 'Anthropic',
    command: 'claude',
    args: [],
    installUrl: 'https://code.claude.com/docs/en/setup',
  },
]

export const acpProgram = (id: string | undefined): AcpProgram | undefined => ACP_PROGRAMS.find((p) => p.id === id)

/** Full path of a command on PATH or in the usual install folders, or null. */
export function findProgram(command: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string | null {
  const win = platform === 'win32'
  const dirs = [...(env.PATH ?? env.Path ?? '').split(win ? ';' : ':'), path.join(home, '.local', 'bin'), ...(win ? [] : ['/opt/homebrew/bin', '/usr/local/bin'])]
  for (const dir of dirs) {
    if (!dir) continue
    for (const ext of win ? ['.exe', '.cmd', '.bat'] : ['']) {
      const file = path.join(dir, command + ext)
      try {
        if (!fs.statSync(file).isFile()) continue
        if (!win) fs.accessSync(file, fs.constants.X_OK)
        return file
      } catch {
        // Not here.
      }
    }
  }
  return null
}
