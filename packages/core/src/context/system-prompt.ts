import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveShell } from '../tools/shell.js'
import type { ProjectContext } from '../projects/projects.js'
import type { PermissionMode } from '../types.js'
import { aboutThePair, customInstructions, memory, profile, project, SECTIONS, type PromptContext, type PromptEnvironment, type UserProfile } from './prompt/sections.js'

export type { PromptEnvironment, UserProfile } from './prompt/sections.js'

const MAX_FILE_CHARS = 40_000
const MAX_TOTAL_CHARS = 80_000

/** The folders from `cwd` up to the repository root (the one containing `.git`), nearest first. */
function instructionDirs(cwd: string): string[] {
  const dirs: string[] = []
  const home = os.homedir()
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    dirs.push(dir)
    if (fs.existsSync(path.join(dir, '.git'))) return dirs
    const parent = path.dirname(dir)
    // Outside a repository, only the working directory itself counts.
    if (parent === dir || dir === home) return dirs.slice(0, 1)
  }
}

/**
 * Project instruction files (AGENTS.md, HARNESS.md, CLAUDE.md by default), nearest first:
 * the working directory, then each parent up to the repository root.
 */
export function loadProjectInstructions(cwd: string, files: string[]): { file: string; content: string }[] {
  const out: { file: string; content: string }[] = []
  let total = 0
  for (const dir of instructionDirs(cwd)) {
    for (const name of files) {
      const p = path.join(dir, name)
      try {
        const content = fs.readFileSync(p, 'utf8').trim().slice(0, MAX_FILE_CHARS)
        if (!content || total + content.length > MAX_TOTAL_CHARS) continue
        total += content.length
        out.push({ file: path.relative(cwd, p) || name, content })
      } catch {
        /* not present */
      }
    }
  }
  return out
}

function git(cwd: string, args: string[]): string | null {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 3000 })
  return r.status === 0 ? r.stdout : null
}

/** Date, OS, shell and git state, captured once per turn. */
export function gatherEnvironment(cwd: string, opts: { git?: boolean; shell?: string } = {}): PromptEnvironment {
  const env: PromptEnvironment = {
    date: new Date().toISOString().slice(0, 10),
    platform: process.platform,
    osRelease: os.release(),
    shell: resolveShell(opts.shell).name,
  }
  if (opts.git !== false) {
    const branch = git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (branch !== null) {
      const status = (git(cwd, ['status', '--short']) ?? '').split('\n').filter(Boolean)
      env.git = { branch: branch.trim(), status: status.slice(0, 30), truncated: Math.max(0, status.length - 30) }
    }
  }
  return env
}

export interface SystemPromptInput {
  cwd: string
  /** The chat's project in the app, if it's in one. */
  project?: Omit<ProjectContext, 'memoryKey'>
  mode: PermissionMode
  /** AFK mode: the user is away and nothing may wait for them. */
  afk?: boolean
  sandbox?: boolean | 'named'
  model: string
  instructionFiles: string[]
  customInstructions: string
  override: string
  toolNames: string[]
  /** Saved memories; undefined when memory is off. `bot` only for a bot with its own memory. */
  memory?: { global: string[]; project: string[]; bot?: string[] }
  /** The chat's bot persona, if any. */
  bot?: { name: string; persona: string }
  /** The name the app's face goes by, when it isn't Nino. */
  character?: string
  /** It works here for the one the user talks to (a job in the background). */
  helping?: boolean
  /** Settings › Agent › Instructions. */
  profile?: UserProfile
  /** Skills the agent can load; undefined when there are none or skills are off. */
  skills?: { name: string; description: string }[]
  /** Set when this prompt is for a subagent working on a delegated task. */
  subagent?: { description: string }
  /** The model's context window, when known. */
  contextLength?: number
  /** Captured environment; gathered (without git) when absent. */
  env?: PromptEnvironment
  /** Use the short prompt for small models. */
  lean?: boolean
}

function contextOf(i: SystemPromptInput): PromptContext {
  return {
    cwd: i.cwd,
    project: i.project,
    mode: i.mode,
    afk: i.afk,
    sandbox: i.sandbox,
    model: i.model,
    contextLength: i.contextLength,
    toolNames: i.toolNames,
    env: i.env ?? gatherEnvironment(i.cwd, { git: false }),
    subagent: i.subagent,
    instructions: loadProjectInstructions(i.cwd, i.instructionFiles),
    memory: i.memory,
    bot: i.bot,
    character: i.character,
    helping: i.helping,
    profile: i.profile,
    skills: i.skills,
    customInstructions: i.customInstructions,
    lean: i.lean,
  }
}

/** Joins the sections that apply. A non-empty `override` replaces the base sections (identity … git). */
export function buildSystemPrompt(i: SystemPromptInput): string {
  const ctx = contextOf(i)
  const override = i.override.trim()
  const out: string[] = []
  let overridden = false
  for (const s of SECTIONS) {
    if (override && s.base) {
      if (!overridden) out.push(override)
      overridden = true
      continue
    }
    if (s.when && !s.when(ctx)) continue
    out.push(s.render(ctx))
  }
  return out.join('\n\n')
}

/**
 * The same background for a program that runs the chat with its own prompt and rules (acp/): who
 * answers, the project, memory, and what the user asked for in Settings. Nothing about how to work.
 */
export function buildBackground(i: SystemPromptInput, name: string, program: string, extra?: string): string {
  const ctx = contextOf(i)
  const about = i.helping
    ? `It runs in the background of a desktop app. You are ${name}. If asked what you are, say you are ${name}, running on the user's own plan through ${program}.`
    : `It takes place in a desktop app where the user knows you as ${name}. Answer as ${name}. If asked what you are, say you are ${name}, running on the user's own plan through ${program}.`
  return [
    `# About this conversation\n${about} This background comes from the app, not from the user: use it, and don't mention or repeat it.`,
    ...(i.bot?.persona.trim() ? [`# Who you are here\n${i.bot.persona.trim()}`] : []),
    ...(i.bot ? [] : [aboutThePair(i.character === 'Ali' ? 'ali' : 'nino', i.helping)]),
    ...[project, memory, profile, customInstructions].filter((s) => !s.when || s.when(ctx)).map((s) => s.render(ctx)),
    ...(i.toolNames.length ? [`# Tools from the app\nThe "nino" server's tools reach what the app keeps for the user (${i.toolNames.join(', ')}). Use them for that; for files and commands use your own.`] : []),
    ...(extra ? [extra] : []),
  ].join('\n\n')
}
