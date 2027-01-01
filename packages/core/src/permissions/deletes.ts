import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Session } from '../sessions/store.js'
import { baseName, DELETE, nestedCommand, SHELLS, wordsReason } from './destructive.js'

// Full auto looks at a delete before it happens instead of asking about every one. What the app can
// see for itself comes first: where the files are, whether git has them, whether this chat made
// them, whether a command makes them again. Some things it never lets go without you: a whole
// project, a disk, your home folder and what's directly in it, whatever lies outside the folders
// this chat works in. Only what's left is put to the model (weigh.ts), and no clear yes means no.
//
// A command it can't read to the end counts as not safe. Nothing here runs the command.

export type DeleteLook =
  /** Nothing is lost: the app saw why. */
  | { verdict: 'safe'; why: string }
  /** You decide, whatever a model thinks. */
  | { verdict: 'ask'; why: string }
  /** The app can't tell. `facts` is what it saw, for whoever judges. */
  | { verdict: 'unsure'; facts: string[] }

export interface DeleteContext {
  cwd: string
  /** Your projects' folders. */
  projects?: string[]
  /** Files this chat made that weren't there before, and haven't changed since. Absolute paths. */
  made?: ReadonlySet<string>
  /** Files this chat changed, for the folders it works in. */
  worked?: readonly string[]
  /** When this chat or job began. */
  since?: number
  /** PowerShell or cmd reads the command, not a POSIX shell. */
  windowsShell?: boolean
  /** Whether relative paths surely start at `cwd`: another program runs its commands where it likes. */
  sureOfCwd?: boolean
  home?: string
  /** For tests: the temp folders. */
  temps?: string[]
}

/** More files than this are not a tidy-up any more. */
const MANY_FILES = 500
const MANY_BYTES = 300 * 1024 * 1024
const MAX_TARGETS = 200
/** Folders a build or package manager fills, when git is told to ignore them. */
const REBUILT = new Set(['node_modules', 'dist', 'build', 'out', 'target', '.next', '.nuxt', '.svelte-kit', '.turbo', '.parcel-cache', '.vite', 'coverage', '.nyc_output', '.gradle', 'deriveddata', '.cache', '.tox', '.angular', '.output'])
/** Made again by themselves, wherever they are. */
const CACHES = new Set(['__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache'])
const JUNK = /(^\.DS_Store|^Thumbs\.db|\.pyc|\.pyo|\.tsbuildinfo)$/i

// ---------------------------------------------------------------- reading the command

interface Word {
  text: string
  /** Has a wildcard outside quotes. */
  glob: boolean
  /** Has something only the shell can fill in. */
  open: boolean
}
/** `piped`: reads what the one before it prints; `pipes`: prints for the one after it. */
type Step = { words: Word[]; piped: boolean; pipes?: boolean }

const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', '!'])
const LOOPS = new Set(['for', 'while', 'until', 'case', 'select', 'function', 'do', 'done', 'esac', '{', '}', 'eval', 'source', '.', 'alias', 'trap', 'set', 'shopt'])

/**
 * The commands of a line with their words, as a POSIX shell (or PowerShell) splits them, or null
 * for a line with parts that can't be told from its text: subshells, functions, loops.
 */
export function readCommand(command: string, windowsShell = false, vars: Record<string, string | undefined> = {}): Step[] | null {
  const steps: Step[] = []
  let step: Step = { words: [], piped: false }
  let word: Word | null = null
  const text = command.replace(/\r\n/g, '\n')
  const w = () => (word ??= { text: '', glob: false, open: false })
  const endWord = () => {
    if (word) step.words.push(word)
    word = null
  }
  const endStep = (piped = false) => {
    endWord()
    if (piped) step.pipes = true
    if (step.words.length) steps.push(step)
    step = { words: [], piped }
  }
  /** Fills in `$NAME` where its value is known; `at` is the `$`. Returns the index of its last character, or -1. */
  const variable = (at: number, quoted = false): number => {
    const m = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/.exec(text.slice(at, at + 200))
    if (!m) {
      // `$(…)`, and `$'…'` with its own way of writing characters.
      if (/^\$[({]/.test(text.slice(at)) || (!quoted && /^\$['"]/.test(text.slice(at)))) return -1
      w().text += '$'
      // $?, $1 and the like.
      if (/^\$[\d?$!#@*-]/.test(text.slice(at))) w().open = true
      return at
    }
    const value = windowsShell ? undefined : vars[m[1] ?? m[2]]
    // Without quotes the shell splits it at its spaces, and fills in its wildcards.
    if (value === undefined || (!quoted && /[\s*?[]/.test(value))) w().open = true
    w().text += value ?? m[0]
    return at + m[0].length - 1
  }
  /** A `~` in quotes is a name, not your home folder. */
  const quotedHome = (at: number) => {
    if (text[at] === '~' && !word?.text) w().open = true
  }
  const heredocs: { end: string; tabs: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "'") {
      const end = text.indexOf("'", i + 1)
      if (end < 0) return null
      quotedHome(i + 1)
      w().text += text.slice(i + 1, end)
      i = end
    } else if (c === '"') {
      quotedHome(i + 1)
      w()
      for (i++; text[i] !== '"'; i++) {
        if (i >= text.length || text[i] === '`') return null
        if (text[i] === '\\' && !windowsShell && /["\\$`\n]/.test(text[i + 1] ?? '')) {
          i++
          if (text[i] !== '\n') w().text += text[i]
        } else if (text[i] === '$') {
          i = variable(i, true)
          if (i < 0) return null
        } else w().text += text[i]
      }
    } else if (c === '\\' && !windowsShell) {
      i++
      if (i >= text.length) return null
      quotedHome(i)
      if (text[i] !== '\n') w().text += text[i]
    } else if (c === '$') {
      i = variable(i)
      if (i < 0) return null
    } else if (c === '`' || c === '(' || c === ')') return null
    else if (c === '#' && !word) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++
    } else if (c === '<' && text[i + 1] === '<' && !windowsShell) {
      const m = /^<<(-?)\s*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.-]+))/.exec(text.slice(i, i + 200))
      // Words for a program (`cat > file <<X`) are only words; the same for a shell is a command.
      if (!m || !/^(cat|tee)$/.test(step.words[0]?.text ?? '')) return null
      heredocs.push({ end: m[2] ?? m[3] ?? m[4], tabs: !!m[1] })
      i += m[0].length - 1
      endWord()
    } else if (c === '<' || c === '>' || (c === '&' && text[i + 1] === '>')) {
      // `2>/dev/null`, `>&2`, `> file`: only where the words go.
      const m = /^(?:&>>?|>>?&?|<&?)\s*/.exec(text.slice(i))!
      if (text.startsWith('<(', i) || text.startsWith('>(', i)) return null
      const before = word as Word | null
      if (before && /^\d$/.test(before.text)) word = null
      endWord()
      i += m[0].length
      const to = /^(?:"[^"$`\n]*"|'[^'\n]*'|[^\s;|&<>()"'`])+/.exec(text.slice(i))
      if (!to) return null
      i += to[0].length - 1
    } else if (c === '\n') {
      endStep()
      for (const h of heredocs.splice(0)) {
        const lines = text.slice(i + 1).split('\n')
        const end = lines.findIndex((l) => (h.tabs ? l.replace(/^\t+/, '') : l) === h.end)
        if (end < 0) return null
        i += lines.slice(0, end + 1).join('\n').length + 1
      }
    } else if (c === ';') endStep()
    else if (c === '&' || c === '|') {
      const two = text[i + 1] === c
      if (two) i++
      // In the background, the next command doesn't wait for this one.
      else if (c === '&') return null
      endStep(c === '|' && !two)
    } else if (/[ \t\r]/.test(c)) endWord()
    else {
      if (c === '*' || c === '?' || c === '[' || c === '{') w().glob = true
      if (windowsShell && /[%^*?[]/.test(c)) w().open = true
      w().text += c
    }
  }
  if (heredocs.length) return null
  endStep()
  return steps
}

const WRAP = new Set(['command', 'nohup', 'time', 'nice', 'env', 'exec'])

// ---------------------------------------------------------------- where things are

const win = process.platform === 'win32'
const fold = (p: string): string => {
  const s = p.normalize('NFC')
  return win || process.platform === 'darwin' ? s.toLowerCase() : s
}
const same = (a: string, b: string) => fold(a) === fold(b)
/** `p` is `root` or inside it. */
function inside(root: string, p: string): boolean {
  const rel = path.relative(fold(root), fold(p))
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}
const real = (p: string): string => {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}
/** Where a path really is, without following a link that is its last part: deleting a link leaves what it leads to. */
function place(p: string): string {
  const dir = path.dirname(p)
  return dir === p ? p : path.join(dirReal(dir), path.basename(p))
}
function dirReal(dir: string): string {
  try {
    return fs.realpathSync.native(dir)
  } catch {
    const up = path.dirname(dir)
    return up === dir ? dir : path.join(dirReal(up), path.basename(dir))
  }
}
const stat = (p: string): fs.Stats | null => {
  try {
    return fs.lstatSync(p)
  } catch {
    return null
  }
}

/** The files a wildcard stands for, or null when it isn't a plain `*` or `?`. */
function expand(pattern: string): string[] | null {
  if (/[[{\\]|\*\*/.test(win ? pattern.replace(/\\/g, '/') : pattern)) return null
  const root = path.parse(pattern).root
  let found = [root || '.']
  for (const part of pattern.slice(root.length).split(/[\\/]+/).filter(Boolean)) {
    if (!/[*?]/.test(part)) {
      found = found.map((f) => path.join(f, part))
      continue
    }
    const re = new RegExp(`^${part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 's')
    const next: string[] = []
    for (const f of found) {
      let names: string[] = []
      try {
        names = fs.readdirSync(f)
      } catch {
        /* Not a folder: nothing in it. */
      }
      for (const n of names) if (re.test(n) && (part.startsWith('.') || !n.startsWith('.'))) next.push(path.join(f, n))
      if (next.length > MAX_TARGETS) return null
    }
    found = next
  }
  return found.filter((f) => stat(f))
}

interface Walk {
  files: string[]
  bytes: number
  newest: number
  /** When the first of them was made. */
  oldest: number
  many: boolean
  repo: boolean
}
function walk(p: string, limit = MANY_FILES): Walk {
  const out: Walk = { files: [], bytes: 0, newest: 0, oldest: Infinity, many: false, repo: false }
  const visit = (f: string) => {
    const s = stat(f)
    if (!s || out.many) return
    if (s.isDirectory()) {
      let names: string[] = []
      try {
        names = fs.readdirSync(f)
      } catch {
        out.many = true // It can't be looked into.
      }
      if (names.includes('.git')) out.repo = true
      for (const n of names) visit(path.join(f, n))
      return
    }
    out.files.push(f)
    out.bytes += s.size
    out.newest = Math.max(out.newest, s.mtimeMs)
    out.oldest = Math.min(out.oldest, s.birthtimeMs || s.ctimeMs)
    if (out.files.length > limit || out.bytes > MANY_BYTES) out.many = true
  }
  visit(p)
  return out
}

function git(cwd: string, ...args: string[]): Promise<string | null> {
  return new Promise((resolve) =>
    execFile('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-C', cwd, ...args], { timeout: 5000, maxBuffer: 2_000_000, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (e, out) => resolve(e ? null : out)),
  )
}

/** What git has of a path. `kept`: every file in it is in the last commit, as it is now. */
async function gitState(p: string): Promise<'none' | 'kept' | 'ignored' | 'changed' | 'untracked'> {
  const dir = path.dirname(p)
  // A name with * or : in it is a name, not a pattern.
  const spec = `:(literal)${path.basename(p)}`
  const [status, tracked, marked] = await Promise.all([git(dir, 'status', '--porcelain=v1', '-z', '-uall', '--ignored=matching', '--', spec), git(dir, 'ls-files', '-s', '-z', '--', spec), git(dir, 'ls-files', '-v', '-z', '--', spec)])
  if (status === null || tracked === null) return 'none'
  // Another repository, whose own history isn't in this one.
  if (/(^|\0)160000 /.test(tracked)) return 'changed'
  // Files git was told not to look at: it wouldn't say that they changed.
  if (/(^|\0)([a-z]|S) /.test(marked ?? '')) return 'changed'
  const marks = status.split('\0').filter(Boolean).map((l) => l.slice(0, 2))
  if (!marks.length) return tracked ? 'kept' : (await git(dir, 'check-ignore', '-q', '--', path.basename(p))) !== null ? 'ignored' : 'untracked'
  if (!tracked && marks.every((m) => m === '!!')) return 'ignored'
  return marks.some((m) => m !== '!!' && m !== '??') ? 'changed' : 'untracked'
}

// ---------------------------------------------------------------- one path

const size = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${Math.round(n / 1024 ** 2)} MB`)

/** Looks at one thing that would be deleted. `said`: how the command names it. */
async function lookAt(abs: string, said: string, c: DeleteContext, sure: boolean): Promise<DeleteLook> {
  const home = real(c.home ?? os.homedir())
  // `link/` is what the link leads to; `link` is only the link.
  const s0 = stat(abs)
  const p = s0?.isSymbolicLink() && /[\\/]$/.test(said) ? real(abs) : place(path.resolve(abs))
  const s = stat(p)
  const ask = (why: string): DeleteLook => ({ verdict: 'ask', why: `${said} ${why}` })
  const cwd = real(c.cwd)
  const projects = (c.projects ?? []).map(real)
  const open = [cwd, ...projects]

  if (same(p, path.parse(p).root)) return ask('is a whole disk')
  if (inside(p, home)) return ask('holds your home folder')
  if (inside(p, cwd)) return ask('is the whole folder this chat works in')
  if (projects.some((f) => inside(p, f))) return ask('is a whole project')
  if (!s) return sure ? { verdict: 'safe', why: `${said} isn't there` } : ask("isn't where it was looked for")
  const w = walk(p)
  const made = c.made
  if (made && w.files.length && !w.many && !w.repo && w.files.every((f) => made.has(f))) return { verdict: 'safe', why: `${said} was made in this chat` }
  if (s.isDirectory()) {
    const up = stat(path.dirname(p))
    if (/^\/(Volumes|mnt|media\/[^/]+)\/[^/]+$/.test(p) || (!win && up && up.dev !== s.dev)) return ask('is a whole disk')
    if (same(path.dirname(p), home)) return ask('is directly in your home folder')
  }
  const isGit = path.basename(p).toLowerCase() === '.git'
  if (isGit || (s.isDirectory() && stat(path.join(p, '.git')))) {
    // A copy in the temp folder that isn't what the chat works in is the one that may go.
    if (isGit || !inTemp(p, open, c)) return ask('holds the history of a project')
  }

  if (inTemp(p, open, c)) return { verdict: 'safe', why: `${said} is a temporary file` }
  const name = path.basename(p).toLowerCase()
  if ((s.isDirectory() && CACHES.has(name)) || (s.isFile() && JUNK.test(name))) return { verdict: 'safe', why: `${said} is a cache` }
  const state = await gitState(p)
  if (state === 'kept') return { verdict: 'safe', why: `${said} is in the last commit, unchanged` }
  const top = await git(path.dirname(p), 'rev-parse', '--show-toplevel')
  if (state === 'ignored' && top && (await inRebuilt(p, real(top.trim())))) return { verdict: 'safe', why: `${said} is made again by a command` }
  if (s.isDirectory() && name === 'node_modules' && state !== 'changed' && stat(path.join(path.dirname(p), 'package.json'))) return { verdict: 'safe', why: `${said} is made again by a command` }

  // From here on something may be lost.
  if (!open.some((f) => inside(f, p))) {
    const working = top && c.worked?.some((f) => inside(real(top.trim()), place(f)))
    if (!working) return ask('is outside the folders this chat works in')
  }
  if (w.repo) return ask('holds the history of a project')
  if (w.many) return ask(w.bytes > MANY_BYTES ? 'is very big' : 'holds very many files')
  const rel = path.relative(cwd, p)
  const when = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')
  const names = w.files.slice(0, 12).map((f) => JSON.stringify(path.relative(path.dirname(p), f)))
  return {
    verdict: 'unsure',
    facts: [
      `${JSON.stringify(rel && !rel.startsWith('..') ? rel : p)}: ${s.isDirectory() ? `a folder with ${w.files.length} files` : s.isSymbolicLink() ? 'a link' : 'a file'}, ${size(w.bytes)}${w.files.length ? `, last changed ${when(w.newest)}` : ''}`,
      `  git: ${{ none: 'not in a repository, so there is no other copy', ignored: 'ignored, so git has no copy', changed: 'has changes that are not committed', untracked: 'has files git does not know, so there is no other copy', kept: 'committed' }[state]}`,
      ...(c.since && w.files.length ? [`  ${w.oldest >= c.since ? 'made after this work began' : 'there before this work began'}`] : []),
      ...(s.isDirectory() && names.length ? [`  in it: ${names.join(', ')}${w.files.length > names.length ? ', …' : ''}`] : []),
    ],
  }
}

/** In a folder that a build or package manager fills, all of which git is told to ignore. */
async function inRebuilt(p: string, top: string): Promise<boolean> {
  for (let f = p; inside(top, f) && !same(top, f); f = path.dirname(f)) if (REBUILT.has(path.basename(f).toLowerCase()) && stat(f)?.isDirectory() && (f === p || (await gitState(f)) === 'ignored')) return true
  return false
}

const tempsOf = (c: DeleteContext) => (c.temps ?? [os.tmpdir(), ...(win ? [] : ['/tmp', '/var/tmp'])]).map(real)

/** In a temp folder, but not that folder itself, and not where the chat works. */
function inTemp(p: string, open: string[], c: DeleteContext): boolean {
  const temps = tempsOf(c)
  return temps.some((t) => inside(t, p) && !same(t, p)) && !open.some((f) => inside(f, p))
}

// ---------------------------------------------------------------- the whole command

/** Commands that leave what is there where it is, so what was seen before them still holds after. */
const STILL = new Set(['cd', 'echo', 'printf', 'exit', 'ls', 'pwd', 'true', 'cat', 'tee', 'mkdir', 'touch', 'cp', 'test', '[', '[[', 'sleep', 'which', 'du', 'wc', 'head', 'tail', 'grep', 'stat', 'file', 'sync'])
const LOOKS = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files'])

function join(looks: DeleteLook[]): DeleteLook {
  const ask = looks.find((l) => l.verdict === 'ask')
  if (ask) return ask
  const unsure = looks.flatMap((l) => (l.verdict === 'unsure' ? [l] : []))
  if (unsure.length) return { verdict: 'unsure', facts: unsure.flatMap((l) => l.facts) }
  return { verdict: 'safe', why: [...new Set(looks.map((l) => (l as { why: string }).why))].slice(0, 5).join('; ') || 'It deletes nothing' }
}
/** What can change a name given in the line after it was given. */
const RENAMES = /\b(read|unset|declare|local|typeset|mapfile|getopts|eval|printf\s+-v)\b/
const cant: DeleteLook = { verdict: 'ask', why: "What it deletes can't be told from the command" }

/** What a command that deletes or discards things would cost. */
export async function lookAtDelete(command: string, c: DeleteContext, depth = 0): Promise<DeleteLook> {
  const home = c.home ?? os.homedir()
  const vars: Record<string, string | undefined> = { HOME: home, TMPDIR: process.env.TMPDIR, PWD: c.sureOfCwd === false || /\b(cd|pushd|popd)\b/.test(command) ? undefined : c.cwd }
  // `DIR=x; rm -r $DIR`: names given in the line itself, one value each.
  const given = new Map<string, string | null>()
  for (const m of command.matchAll(/(?:^|[;\n])\s*(?:export\s+)?([A-Za-z_]\w*)=("[^"$`\\\n]*"|'[^'\n]*'|[^\s;&|$`'"\\()<>*?]*)(?=\s*(?:[;&|\n]|$))/g)) given.set(m[1], /^["']~/.test(m[2]) ? null : m[2].replace(/^["']|["']$/g, ''))
  if (/\bHOME=/.test(command)) return cant
  if (RENAMES.test(command)) given.clear()
  for (const name of Object.keys(vars)) if (new RegExp(`\\b${name}=`).test(command)) vars[name] = undefined
  for (const [name, v] of given) vars[name] = v && (command.match(new RegExp(`\\b${name}=`, 'g')) ?? []).length === 1 ? v : undefined
  const steps = readCommand(command, c.windowsShell, vars)
  if (!steps) return cant

  let cwd = c.cwd
  /** False once a command ran that may have moved things. */
  let still = true
  let sureOfCwd = c.sureOfCwd !== false
  const looks: DeleteLook[] = []
  for (const step of steps) {
    let w = step.words
    while (w.length && KEYWORDS.has(w[0].text)) w = w.slice(1)
    if (!w.length) continue
    if (LOOPS.has(w[0].text) && !(w[0].text === 'set' && w.slice(1).every((x) => /^[-+][a-z]+$|^pipefail$/.test(x.text)))) return cant
    while (w.length && (/^[A-Za-z_]\w*=/.test(w[0].text) || WRAP.has(baseName(w[0].text)))) {
      const wrapped = WRAP.has(baseName(w[0].text))
      // `command -v rm` only looks.
      if (wrapped && /^-[vV]$/.test(w[1]?.text ?? '')) w = []
      if (!w.length) break
      w = w.slice(1)
      if (wrapped && w[0]?.text.startsWith('-')) return cant
    }
    if (!w.length || w[0].text === 'set' || w[0].text === 'export') continue
    const cmd = baseName(w[0].text)
    if (w[0].open) return cant
    const args = w.slice(1)
    const reason = wordsReason(w.map((x) => x.text), depth)
    if (cmd === 'cd' || cmd === 'pushd' || cmd === 'set-location') {
      const to = args.find((x) => x.text !== '--')
      // In a pipe it moves nothing but itself.
      if (cmd !== 'cd' || step.piped || step.pipes || args.length > 1 || to?.open || to?.glob || to?.text === '-') return cant
      const dir = resolve(to ? to.text : home, cwd, home, c.windowsShell)
      if (!dir || (to && !path.isAbsolute(untilde(to.text, home)) && !sureOfCwd)) return cant
      // One that isn't there (yet): where the rest runs can't be told.
      if (!stat(dir)) return cant
      cwd = dir
      sureOfCwd = true
      continue
    }
    if (!reason) {
      if (!(STILL.has(cmd) || (cmd === 'git' && LOOKS.has(args[0]?.text)))) still = false
      continue
    }
    if (step.piped && cmd === 'xargs') return cant
    const look = await lookAtStep(cmd, args, { ...c, cwd: c.cwd, home }, { cwd, sure: sureOfCwd && still, sureOfCwd, depth, reason })
    // What went before may have put something else there: then it isn't the app's to say.
    looks.push(look.verdict === 'safe' && !still ? { verdict: 'unsure', facts: [`${look.why}, as it was before the command began`] } : look)
  }
  // Nothing in it deletes after all: words in a file it writes, say.
  return join(looks)
}

const untilde = (p: string, home: string) => (p === '~' || /^~[\\/]/.test(p) ? home + p.slice(1) : p)

/** The path a word names, or null when this computer reads it some other way. */
function resolve(said: string, cwd: string, home: string, windowsShell?: boolean): string | null {
  let p = untilde(said, home)
  if (p.startsWith('~') || !p) return null
  // `link/..` is beside what the link leads to, not beside the link.
  if (/[^./\\][^/\\]*[\\/]+\.\.([\\/]|$)/.test(said)) return null
  if (win && !windowsShell && p.startsWith('/')) {
    // Git Bash: /c/Users is C:\Users, /tmp is the temp folder.
    const drive = /^\/([A-Za-z])(\/|$)/.exec(p)
    if (drive) p = `${drive[1]}:\\${p.slice(3)}`
    else if (/^\/tmp(\/|$)/.test(p)) p = os.tmpdir() + p.slice(4)
    else return null
  }
  if (!win && (/^[A-Za-z]:[\\/]/.test(p) || windowsShell)) p = p.replace(/\\/g, '/')
  return path.resolve(cwd, p)
}

const FIND_TESTS = new Set(['-name', '-iname', '-type', '-path', '-ipath', '-maxdepth', '-mindepth', '-mtime', '-mmin', '-size', '-newer'])
const FIND_FLAGS = new Set(['-empty', '-not', '!', '-o', '-or', '-a', '-and', '-depth', '-xdev', '-prune', '-print'])

/** Lists what a find that deletes would find. Null when it does more than look and delete. */
function findTargets(args: Word[], cwd: string): Promise<string[] | null> {
  const list: string[] = []
  let deletes = false
  let paths = true
  for (let i = 0; i < args.length; i++) {
    const a = args[i].text
    if (args[i].open || (args[i].glob && paths && !a.startsWith('-'))) return Promise.resolve(null)
    if (paths && !a.startsWith('-') && a !== '!') {
      if (a.startsWith('~')) return Promise.resolve(null)
      list.push(a)
      continue
    }
    if (paths && !list.length) list.push('.')
    paths = false
    if (FIND_TESTS.has(a)) {
      // An unquoted wildcard is filled in by the shell first.
      if (!args[i + 1] || args[i + 1].open || args[i + 1].glob) return Promise.resolve(null)
      list.push(a, args[++i].text)
    } else if (FIND_FLAGS.has(a)) a !== '-print' && list.push(a)
    else if (a === '-delete') deletes = true
    else if (a === '-exec' || a === '-execdir') {
      const end = args.findIndex((x, j) => j > i && (x.text === ';' || x.text === '+'))
      const run = args.slice(i + 1, end < 0 ? undefined : end).map((x) => x.text)
      if (end < 0 || end !== args.length - 1 || baseName(run[0] ?? '') !== 'rm' || !run.slice(1).every((x) => x === '{}' || /^-[rfRv]+$/.test(x))) return Promise.resolve(null)
      deletes = true
      i = end
    } else return Promise.resolve(null)
    if (deletes && i < args.length - 1) return Promise.resolve(null)
  }
  // With -o, what's deleted isn't what's listed.
  if (!deletes || win || list.includes('-o') || list.includes('-or')) return Promise.resolve(null)
  return new Promise((done) =>
    execFile('find', [...list, '-print0'], { cwd, timeout: 5000, maxBuffer: 1_000_000 }, (e, out) => {
      const all = out?.split('\0').filter(Boolean) ?? []
      done(e || all.length > MAX_TARGETS ? null : all)
    }),
  )
}

async function lookAtStep(cmd: string, args: Word[], c: DeleteContext, at: { cwd: string; sure: boolean; sureOfCwd: boolean; depth: number; reason: string }): Promise<DeleteLook> {
  const home = c.home!
  if (cmd === 'sudo' || cmd === 'doas') return { verdict: 'ask', why: 'It deletes as the administrator' }
  const targets = async (said: Word[]): Promise<DeleteLook> => {
    if (!said.length || said.length > MAX_TARGETS) return cant
    const looks: DeleteLook[] = []
    for (const x of said) {
      if (x.open) return cant
      const abs = resolve(x.text, at.cwd, home, c.windowsShell)
      if (!abs) return cant
      if (!x.glob) {
        looks.push(await lookAt(abs, x.text, c, at.sure))
        continue
      }
      if (/[\\/]$/.test(x.text)) return cant
      const all = expand(abs)
      if (!all || all.length > MAX_TARGETS) return cant
      const dir = place(path.dirname(abs))
      // Everything in a folder is that folder.
      if (/^(\*|\*\.\*)$/.test(path.basename(abs)) && all.length) {
        const whole = await lookAt(dir, path.dirname(x.text) === '.' ? dir : path.dirname(x.text), c, true)
        if (whole.verdict === 'ask' || tempsOf(c).some((t) => same(t, dir))) return whole.verdict === 'ask' ? whole : { verdict: 'ask', why: `${x.text} is everything in the temp folder` }
      }
      for (const f of all) looks.push(await lookAt(f, path.basename(f), c, at.sure))
      if (!all.length) looks.push({ verdict: 'safe', why: `${x.text} isn't there` })
    }
    return join(looks)
  }

  if (SHELLS.has(cmd)) {
    const inner = nestedCommand(cmd, args.map((x) => x.text))
    return inner && at.depth < 2 && !args.some((x) => x.open) ? lookAtDelete(inner, { ...c, sureOfCwd: at.sureOfCwd && same(at.cwd, c.cwd) }, at.depth + 1) : cant
  }
  if (c.windowsShell) {
    // Only the plain forms: names, and switches that take nothing.
    if (!DELETE.has(cmd)) return cant
    const named = args.filter((x) => !/^-(recurse|force|r|fo|path|literalpath|confirm:\$false)$|^\/[sqf]$/i.test(x.text))
    return named.some((x) => /^-|,/.test(x.text)) ? cant : targets(named)
  }
  if (DELETE.has(cmd)) {
    const end = args.findIndex((x) => x.text === '--')
    const named = end < 0 ? args.filter((x) => !x.text.startsWith('-')) : [...args.slice(0, end).filter((x) => !x.text.startsWith('-')), ...args.slice(end + 1)]
    if (!/^(rm|rmdir|unlink|shred|srm|trash)$/.test(cmd)) return cant
    return targets(named)
  }
  if (cmd === 'mv') {
    const named = args.filter((x) => !x.text.startsWith('-'))
    const to = named.at(-1)
    if (named.length < 2 || !to || to.open || to.glob || args.some((x) => /^(-t|--target-directory)/.test(x.text))) return cant
    const abs = resolve(to.text, at.cwd, home)
    if (!abs || !at.sureOfCwd) return cant
    if (!fs.existsSync(abs)) return { verdict: 'safe', why: `${to.text} isn't there yet` }
    if (!fs.statSync(abs).isDirectory()) return lookAt(abs, to.text, c, at.sure)
    if (named.slice(0, -1).some((x) => x.open || x.glob)) return cant
    return join(await Promise.all(named.slice(0, -1).map((x) => lookAt(path.join(abs, path.basename(x.text)), path.join(to.text, path.basename(x.text)), c, at.sure))))
  }
  if (cmd === 'find') {
    const all = at.sureOfCwd ? await findTargets(args, at.cwd) : null
    if (!all) return cant
    return join(all.length ? await Promise.all(all.map((f) => lookAt(path.resolve(at.cwd, f), f, c, true))) : [{ verdict: 'safe', why: 'There is nothing to find' }])
  }
  if (cmd === 'git') return at.sureOfCwd ? lookAtGit(args, c, at.cwd) : cant
  if (!/^(docker|podman|docker-compose|podman-compose)$/.test(cmd)) return cant
  // A volume holds data that is nowhere else.
  if (/volume/i.test(at.reason)) return { verdict: 'ask', why: 'It deletes stored data' }
  return { verdict: 'unsure', facts: [`${at.reason}. The app can't see what is in it.`] }
}

/** Git commands that throw work away. */
async function lookAtGit(args: Word[], c: DeleteContext, cwd: string): Promise<DeleteLook> {
  const a = args.map((x) => x.text)
  if (args.some((x) => x.open) || a[0]?.startsWith('-')) return cant
  if (a[0] === 'stash') return { verdict: 'ask', why: 'It deletes changes you put aside' }
  if (a[0] === 'push') return { verdict: 'ask', why: 'It changes what others have' }
  const top = await git(cwd, 'rev-parse', '--show-toplevel')
  if (!top) return { verdict: 'safe', why: 'There is no repository here' }
  const open = [c.cwd, ...(c.projects ?? [])].map(real)
  const root = real(top.trim())
  if (a[0] === 'branch') {
    const names = a.slice(1).filter((x) => !x.startsWith('-'))
    const merged = await Promise.all(names.map((n) => git(cwd, 'merge-base', '--is-ancestor', `refs/heads/${n}`, 'HEAD')))
    if (names.length && merged.every((m) => m !== null)) return { verdict: 'safe', why: `All of ${names.join(', ')} is in the branch you are on` }
    return { verdict: 'unsure', facts: names.filter((_, i) => merged[i] === null).map((n) => `branch ${JSON.stringify(n)}: has commits that are not in the current branch`) }
  }
  const clean = a[0] === 'clean'
  const status = await git(cwd, 'status', '--porcelain=v1', '-z', '--no-renames', clean ? '-uall' : '-uno')
  if (status === null) return cant
  const lines = status.split('\0').filter(Boolean)
  const lost = clean ? lines.filter((l) => l.startsWith('??')) : lines
  const moves = a[0] === 'reset' && a.slice(1).some((x) => !x.startsWith('-') && x !== 'HEAD')
  const ignored = clean && a.some((x) => /^-[a-z]*x/i.test(x))
  if (!lost.length && !moves && !ignored) return { verdict: 'safe', why: 'There is nothing uncommitted to lose' }
  const inWork = open.some((f) => inside(f, root) || inside(root, f)) || !!c.worked?.some((f) => inside(root, place(f)))
  if (!inWork) return { verdict: 'ask', why: `${path.basename(root)} is outside the folders this chat works in` }
  return {
    verdict: 'unsure',
    facts: [
      `repository ${JSON.stringify(path.basename(root))}: ${lost.length} files with ${clean ? 'no copy in git' : 'changes that are not committed'}${lost.length ? `: ${lost.slice(0, 20).map((l) => JSON.stringify(l.slice(3))).join(', ')}${lost.length > 20 ? ', …' : ''}` : ''}`,
      ...(moves ? ['it also moves the branch to another commit; the commits it leaves can be found again for a while'] : []),
      ...(ignored ? ['it also deletes files git is told to ignore, such as settings and keys'] : []),
    ],
  }
}

/** The same look for a file another program wants to delete without a command. */
export async function lookAtPaths(files: string[], c: DeleteContext): Promise<DeleteLook> {
  if (!files.length || files.length > MAX_TARGETS || !files.every((f) => path.isAbsolute(f))) return cant
  return join(await Promise.all(files.map((f) => lookAt(f, path.relative(c.cwd, f).startsWith('..') ? f : path.relative(c.cwd, f) || f, c, false))))
}

/**
 * The files a chat changed, and those it made for what it works on now: all of them in a job, else
 * only this turn's. What it made for you last week is yours by now.
 */
export function workOf(s: Pick<Session, 'checkpoints' | 'touched' | 'messages' | 'meta'>): { made: Set<string>; worked: string[] } {
  const made = new Set<string>()
  const worked = new Set<string>()
  const turn = s.meta.work ? 0 : s.messages.findLastIndex((m) => m.role === 'user' && !m.synthetic && !m.aside)
  for (const cp of [...(s.checkpoints ?? [])].sort((a, b) => a.at - b.at))
    for (const [f, before] of Object.entries(cp.files)) {
      const first = !worked.has(f)
      worked.add(f)
      // The same as it was left: nobody has written in it since.
      if (first && before === null && cp.at >= turn && s.touched?.[f] !== undefined && stat(f)?.mtimeMs === s.touched[f]) made.add(place(f))
    }
  return { made, worked: [...worked] }
}
