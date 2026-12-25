import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { SessionMeta } from '../sessions/store.js'
import { ProjectSchema, type Project, type Settings } from '../settings/schema.js'

// Projects: a name, a description, instructions, files, memory and chats, kept by the app. The
// code folder is one optional setting of a project. A project's own things live in the data folder
// (`projects/<id>/`), so nothing is ever written into the user's folder and nothing in it is moved.
//
//   projects/<id>/files/   files the user added
//   projects/<id>/work/    where chats run when the project has no code folder
//   chats/                 where chats with no project run

const nfc = (p: string) => p.normalize('NFC')

/** Where chats with no project run. */
export const looseChatsDir = (dataDir: string) => nfc(path.join(dataDir, 'chats'))

export const projectDir = (dataDir: string, id: string) => {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error('Invalid project id')
  return nfc(path.join(dataDir, 'projects', id))
}

export const projectFilesDir = (dataDir: string, id: string) => path.join(projectDir(dataDir, id), 'files')

/** The folder a project's chats run in: its code folder, or one the app keeps for it. Also the key of its memory. */
export const projectWorkDir = (dataDir: string, p: Pick<Project, 'id' | 'folder'>) => (p.folder ? nfc(p.folder) : path.join(projectDir(dataDir, p.id), 'work'))

/** The project whose chats run in `dir`. */
export function projectForDir(projects: readonly Project[], dataDir: string, dir: string): Project | undefined {
  const want = nfc(dir)
  return projects.find((p) => projectWorkDir(dataDir, p) === want)
}

/** The project a chat belongs to: the one saved with it, else the one whose folder it runs in. */
export function projectOf(projects: readonly Project[], dataDir: string, meta: Pick<SessionMeta, 'cwd' | 'projectId'>): Project | undefined {
  return (meta.projectId ? projects.find((p) => p.id === meta.projectId) : undefined) ?? projectForDir(projects, dataDir, meta.cwd)
}

const baseOf = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir

/** The folder's name, with its parent's when another project already has that name. */
export function projectNameFor(folder: string, taken: readonly string[]): string {
  const base = baseOf(folder).slice(0, 80) || 'Project'
  const used = new Set(taken.map((n) => n.toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  const parent = baseOf(path.dirname(folder))
  const named = `${base} (${parent})`.slice(0, 80)
  if (parent && parent !== base && !used.has(named.toLowerCase())) return named
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base.slice(0, 72)} ${n}`
}

/** The id a folder's project gets. It follows from the path, so making it twice gives the same project. */
export const folderProjectId = (folder: string) => `f-${createHash('sha256').update(nfc(folder)).digest('hex').slice(0, 16)}`

export function newProject(input: { name: string; description?: string; instructions?: string; folder?: string | null; archived?: boolean; createdAt?: number }, taken: readonly Project[] = []): Project {
  const folder = input.folder ? nfc(input.folder) : null
  const own = folder ? folderProjectId(folder) : ''
  // A project that later moved to another folder keeps its id, so a new one for the old folder needs its own.
  const id = own && !taken.some((p) => p.id === own) ? own : `p-${randomUUID().slice(0, 13)}`
  return ProjectSchema.parse({ ...input, folder, id, createdAt: input.createdAt ?? Date.now() })
}

/** Adds a project for `folder` unless one has it already. */
export function withFolderProject(projects: readonly Project[], dataDir: string, folder: string, extra: { archived?: boolean; createdAt?: number } = {}): Project[] {
  if (projectForDir(projects, dataDir, folder) || nfc(folder) === looseChatsDir(dataDir)) return [...projects]
  return [...projects, newProject({ name: projectNameFor(folder, projects.map((p) => p.name)), folder, ...extra }, projects)]
}

/**
 * Turns folders into projects. Every folder open in the sidebar becomes a project in the same
 * order. The first time, folders that were closed but still have chats become archived projects, so
 * those chats can be found again. Chats, memory and the folders themselves are not touched: a chat
 * finds its project by the folder it runs in. Running it again changes nothing.
 */
export function foldersToProjects(settings: Settings, dataDir: string, chats: readonly Pick<SessionMeta, 'cwd' | 'createdAt' | 'projectId'>[]): Settings {
  const first = !settings.app.projectsMade
  const oldest = new Map<string, number>()
  for (const c of chats) oldest.set(nfc(c.cwd), Math.min(oldest.get(nfc(c.cwd)) ?? Infinity, c.createdAt || Infinity))
  const made = (dir: string) => {
    const at = oldest.get(nfc(dir))
    return at !== undefined && Number.isFinite(at) ? { createdAt: at } : {}
  }
  let projects: Project[] = [...settings.projects]
  // Settings from before several folders could be open only knew the last one.
  const open = settings.app.openWorkspaces.length ? settings.app.openWorkspaces : first && settings.app.lastWorkspace ? [settings.app.lastWorkspace] : []
  for (const dir of open) projects = withFolderProject(projects, dataDir, dir, made(dir))
  if (first) {
    const own = nfc(dataDir) + path.sep
    for (const c of chats) {
      const dir = nfc(c.cwd)
      // Chats that ran inside the app's own data folder never had a folder of the user's.
      if (projectOf(projects, dataDir, c) || dir === nfc(dataDir) || dir.startsWith(own)) continue
      projects = withFolderProject(projects, dataDir, dir, { archived: true, ...made(dir) })
    }
  }
  if (!first && projects.length === settings.projects.length) return settings
  return { ...settings, projects, app: { ...settings.app, projectsMade: true } }
}

// ---------------------------------------------------------------- files

export type ProjectFileKind = 'text' | 'image' | 'pdf' | 'other'

export interface ProjectFile {
  name: string
  path: string
  bytes: number
  kind: ProjectFileKind
}

export const MAX_PROJECT_FILE_BYTES = 30 * 1024 * 1024
export const MAX_PROJECT_FILES = 100
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i

function kindOf(file: string): ProjectFileKind {
  if (IMAGE_EXT.test(file)) return 'image'
  if (/\.pdf$/i.test(file)) return 'pdf'
  let fd: number | undefined
  try {
    fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(8000)
    const n = fs.readSync(fd, head, 0, head.length, 0)
    return head.subarray(0, n).includes(0) ? 'other' : 'text'
  } catch {
    return 'other'
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

/** The files the user added to a project, by name. */
export function listProjectFiles(dataDir: string, id: string): ProjectFile[] {
  const dir = projectFilesDir(dataDir, id)
  let names: string[]
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  const out: ProjectFile[] = []
  for (const name of names.sort((a, b) => a.localeCompare(b))) {
    const file = path.join(dir, name)
    try {
      const stat = fs.statSync(file)
      if (stat.isFile() && !name.startsWith('.')) out.push({ name, path: file, bytes: stat.size, kind: kindOf(file) })
    } catch {
      /* gone meanwhile */
    }
  }
  return out
}

/** Copies a file into the project (the original stays where it is). A taken name gets a number. */
export function addProjectFile(dataDir: string, id: string, source: string): ProjectFile {
  const stat = fs.statSync(source)
  const base = path.basename(source)
  if (!stat.isFile()) throw new Error(`"${base}" is a folder. Add files, or make it the project's code folder.`)
  if (stat.size > MAX_PROJECT_FILE_BYTES) throw new Error(`"${base}" is too large; project files can be up to ${MAX_PROJECT_FILE_BYTES / 1024 / 1024} MB.`)
  if (listProjectFiles(dataDir, id).length >= MAX_PROJECT_FILES) throw new Error(`A project can have up to ${MAX_PROJECT_FILES} files.`)
  const dir = projectFilesDir(dataDir, id)
  fs.mkdirSync(dir, { recursive: true })
  const { name, ext } = path.parse(base.replace(/^\.+/, '') || 'file')
  let target = path.join(dir, `${name}${ext}`)
  for (let n = 2; fs.existsSync(target); n++) target = path.join(dir, `${name} ${n}${ext}`)
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
  return { name: path.basename(target), path: target, bytes: stat.size, kind: kindOf(target) }
}

/** Removes the project's copy of a file. */
export function removeProjectFile(dataDir: string, id: string, name: string): void {
  if (!name || name !== path.basename(name) || name === '.' || name === '..') throw new Error('Invalid file name')
  fs.rmSync(path.join(projectFilesDir(dataDir, id), name), { force: true })
}

// ---------------------------------------------------------------- prompt

/** What an agent is told about its chat's project. */
export interface ProjectContext {
  name: string
  description: string
  instructions: string
  /** Files the user added. `text` is set for short text files, which go into the prompt whole. */
  files: { name: string; path: string; kind: ProjectFileKind; text?: string }[]
  /** Project memory is kept under this folder's key, so it follows the project to a new code folder. */
  memoryKey: string
}

/** Text files up to this size are put in the prompt; longer ones are listed for the agent to read. */
export const INLINE_FILE_CHARS = 8_000
export const INLINE_TOTAL_CHARS = 24_000

export function projectContext(project: Project, dataDir: string): ProjectContext {
  let left = INLINE_TOTAL_CHARS
  const files = listProjectFiles(dataDir, project.id).map((f): ProjectContext['files'][number] => {
    const entry = { name: f.name, path: f.path, kind: f.kind }
    if (f.kind !== 'text' || f.bytes > INLINE_FILE_CHARS * 4) return entry
    try {
      const text = fs.readFileSync(f.path, 'utf8').trim()
      if (!text || text.length > INLINE_FILE_CHARS || text.length > left) return entry
      left -= text.length
      return { ...entry, text }
    } catch {
      return entry
    }
  })
  return { name: project.name, description: project.description, instructions: project.instructions, files, memoryKey: projectWorkDir(dataDir, project) }
}

/** The context for a chat, or undefined for a chat with no project. */
export function chatProjectContext(settings: Settings, dataDir: string, meta: Pick<SessionMeta, 'cwd' | 'projectId'>): ProjectContext | undefined {
  const p = projectOf(settings.projects, dataDir, meta)
  return p && projectContext(p, dataDir)
}
