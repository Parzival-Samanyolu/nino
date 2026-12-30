import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildSystemPrompt } from '../src/context/system-prompt.js'
import {
  addProjectFile,
  chatProjectContext,
  folderProjectId,
  foldersToProjects,
  listProjectFiles,
  looseChatsDir,
  newProject,
  projectDir,
  projectFilesDir,
  projectNameFor,
  projectOf,
  projectWorkDir,
  removeProjectFile,
  withFolderProject,
} from '../src/projects/projects.js'
import { newSession, SessionStore } from '../src/sessions/store.js'
import { defaultSettings, parseSettings, type Settings } from '../src/settings/schema.js'
import { exportSettings, importSettings, resetSettings } from '../src/settings/transfer.js'

const model = { providerId: 'openai', modelId: 'gpt' }
let data: string
let work: string

beforeEach(() => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nino-projects-')))
  data = path.join(root, 'data')
  work = path.join(root, 'work')
  fs.mkdirSync(data)
  fs.mkdirSync(work)
})
afterEach(() => fs.rmSync(path.dirname(data), { recursive: true, force: true }))

const folder = (name: string) => {
  const dir = path.join(work, name)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
/** Settings as 5.x left them: open folders, no projects. */
const before = (open: string[], extra: Partial<Settings['app']> = {}): Settings =>
  parseSettings({ app: { openWorkspaces: open, lastWorkspace: open[0] ?? null, recentWorkspaces: open, ...extra } })
const chat = (cwd: string, createdAt = 1000) => ({ cwd, createdAt })

describe('turning folders into projects', () => {
  it('makes one project per open folder, in the same order', () => {
    const [a, b] = [folder('site'), folder('api')]
    const s = foldersToProjects(before([b, a]), data, [])
    expect(s.projects.map((p) => [p.name, p.folder, p.archived])).toEqual([
      ['api', b, false],
      ['site', a, false],
    ])
    expect(s.app.projectsMade).toBe(true)
    expect(s.app.openWorkspaces).toEqual([b, a])
  })

  it('loses no chat: every saved chat is in a project or listed with no project', () => {
    const [open, closed] = [folder('open'), folder('closed')]
    const store = new SessionStore(path.join(data, 'sessions'))
    const gone = path.join(work, 'deleted-long-ago')
    for (const cwd of [open, open, closed, gone, path.join(data, 'home')]) {
      const s = newSession(cwd, model)
      s.messages.push({ role: 'user', content: `in ${cwd}` })
      store.save(s)
    }
    const chats = store.list()
    expect(chats).toHaveLength(5)
    const files = fs.readdirSync(path.join(data, 'sessions')).map((f) => [f, fs.readFileSync(path.join(data, 'sessions', f), 'utf8')])

    const s = foldersToProjects(before([open]), data, chats)
    const by = (name: string) => chats.filter((m) => projectOf(s.projects, data, m)?.name === name).length
    expect(by('open')).toBe(2)
    expect(by('closed')).toBe(1)
    expect(by('deleted-long-ago')).toBe(1)
    // A chat from the app's own folder has no project, and stays a chat.
    expect(chats.filter((m) => !projectOf(s.projects, data, m)).map((m) => m.cwd)).toEqual([path.join(data, 'home')])
    // Closed folders come back as archived, so the sidebar shows what it showed before.
    expect(s.projects.filter((p) => !p.archived).map((p) => p.name)).toEqual(['open'])
    // Nothing on disk was rewritten or moved.
    expect(fs.readdirSync(path.join(data, 'sessions')).map((f) => [f, fs.readFileSync(path.join(data, 'sessions', f), 'utf8')])).toEqual(files)
    expect(fs.readdirSync(open)).toEqual([])
  })

  it('changes nothing when it runs again', () => {
    const [a, b] = [folder('a'), folder('b')]
    const once = foldersToProjects(before([a]), data, [chat(b)])
    expect(foldersToProjects(once, data, [chat(b)])).toBe(once)
    // A project deleted later doesn't come back because its chats are still there.
    const removed = { ...once, projects: once.projects.filter((p) => p.name !== 'b') }
    expect(foldersToProjects(removed, data, [chat(b)])).toBe(removed)
    // Reading the saved file back keeps every project.
    expect(parseSettings(JSON.parse(JSON.stringify(once))).projects).toEqual(once.projects)
  })

  it('adds a folder that an older version opened meanwhile', () => {
    const [a, b] = [folder('a'), folder('b')]
    const once = foldersToProjects(before([a]), data, [])
    const s = foldersToProjects({ ...once, app: { ...once.app, openWorkspaces: [a, b] } }, data, [])
    expect(s.projects.map((p) => p.name)).toEqual(['a', 'b'])
  })

  it('uses the last folder when settings are from before several could be open', () => {
    const a = folder('a')
    expect(foldersToProjects(before([], { lastWorkspace: a }), data, []).projects.map((p) => p.folder)).toEqual([a])
  })

  it('treats both spellings of an accented folder name as one folder', () => {
    const nfd = path.join(work, 'Bülbül'.normalize('NFD'))
    const nfc = path.join(work, 'Bülbül'.normalize('NFC'))
    const s = foldersToProjects(before([nfd]), data, [chat(nfc)])
    expect(s.projects).toHaveLength(1)
    expect(projectOf(s.projects, data, chat(nfd))?.id).toBe(projectOf(s.projects, data, chat(nfc))?.id)
  })

  it('gives folders with the same name different project names', () => {
    const [a, b, c] = [folder('one/app'), folder('two/app'), folder('three/two/app')]
    expect(foldersToProjects(before([a, b, c]), data, []).projects.map((p) => p.name)).toEqual(['app', 'app (two)', 'app 2'])
    expect(projectNameFor('C:\\code\\Shop', [])).toBe('Shop')
  })

  it('dates a project by its oldest chat', () => {
    const a = folder('a')
    expect(foldersToProjects(before([a]), data, [chat(a, 500), chat(a, 200)]).projects[0].createdAt).toBe(200)
  })
})

describe('projects and their chats', () => {
  it('keeps a chat in its project after the code folder changes', () => {
    const [a, b] = [folder('a'), folder('b')]
    const store = new SessionStore(path.join(data, 'sessions'))
    const p = newProject({ name: 'Site', folder: a })
    const s = newSession(a, model)
    s.messages.push({ role: 'user', content: 'hi' })
    store.save(s)
    const saved = store.list()[0].updatedAt
    store.setProject(s.meta.id, p.id)
    const [meta] = store.list()
    expect(meta.projectId).toBe(p.id)
    expect(meta.updatedAt).toBe(saved)
    expect(projectOf([{ ...p, folder: b }], data, meta)?.name).toBe('Site')
    // With the project deleted, the chat has none and can still be opened.
    expect(projectOf([], data, meta)).toBeUndefined()
    expect(store.load(s.meta.id)?.messages).toHaveLength(1)
  })

  it('gives the old folder a new project of its own when the first one moved on', () => {
    const [a, b] = [folder('a'), folder('b')]
    const moved = { ...newProject({ name: 'Site', folder: a }), folder: b }
    const all = withFolderProject([moved], data, a)
    expect(all).toHaveLength(2)
    expect(moved.id).toBe(folderProjectId(a))
    expect(all[1].id).not.toBe(moved.id)
    expect(withFolderProject(all, data, a)).toEqual(all)
  })

  it('works without a code folder, in a folder of the app', () => {
    const p = newProject({ name: 'Ideas' })
    expect(p.folder).toBeNull()
    expect(projectWorkDir(data, p)).toBe(path.join(data, 'projects', p.id, 'work'))
    expect(projectOf([p], data, chat(projectWorkDir(data, p)))?.id).toBe(p.id)
    expect(projectOf([p], data, chat(looseChatsDir(data)))).toBeUndefined()
    expect(() => projectDir(data, '../../etc')).toThrow()
  })
})

describe('project files', () => {
  it('copies files in, numbers taken names and removes only the copy', () => {
    const src = path.join(work, 'notes.md')
    fs.writeFileSync(src, 'first')
    const { id } = newProject({ name: 'P' })
    expect(addProjectFile(data, id, src).name).toBe('notes.md')
    fs.writeFileSync(src, 'second')
    expect(addProjectFile(data, id, src).name).toBe('notes 2.md')
    expect(listProjectFiles(data, id).map((f) => [f.name, f.kind])).toEqual([
      ['notes 2.md', 'text'],
      ['notes.md', 'text'],
    ])
    removeProjectFile(data, id, 'notes.md')
    expect(listProjectFiles(data, id).map((f) => f.name)).toEqual(['notes 2.md'])
    expect(fs.readFileSync(src, 'utf8')).toBe('second')
  })

  it('refuses folders and names that lead outside', () => {
    const { id } = newProject({ name: 'P' })
    expect(() => addProjectFile(data, id, folder('sub'))).toThrow(/folder/)
    for (const name of ['../settings.json', '..', '', 'a/b']) expect(() => removeProjectFile(data, id, name)).toThrow()
    expect(listProjectFiles(data, id)).toEqual([])
  })
})

describe('what an agent is told', () => {
  it('gets the instructions, short text files whole and the rest by path', () => {
    const a = folder('a')
    const p = newProject({ name: 'Shop', folder: a, description: 'An online shop', instructions: 'Answer in Turkish.' })
    const put = (name: string, body: string | Buffer) => {
      fs.writeFileSync(path.join(work, name), body)
      addProjectFile(data, p.id, path.join(work, name))
    }
    put('brand.md', 'Our colors are black and white.')
    put('long.txt', 'x'.repeat(50_000))
    put('logo.png', Buffer.from([0x89, 0x50, 0, 1]))
    const settings = { ...defaultSettings(), projects: [p] }
    const ctx = chatProjectContext(settings, data, chat(a))!
    expect(ctx.memoryKey).toBe(a)
    expect(ctx.files.map((f) => [f.name, f.text !== undefined])).toEqual([
      ['brand.md', true],
      ['logo.png', false],
      ['long.txt', false],
    ])
    const prompt = buildSystemPrompt({ cwd: a, mode: 'ask', model: 'm', contextLength: 200_000, instructionFiles: [], customInstructions: '', override: '', toolNames: [], memory: { global: [], project: [] }, skills: [], env: { date: '2026-12-25', platform: 'linux', osRelease: '6', shell: 'bash' }, project: ctx })
    for (const part of ['Shop', 'An online shop', 'Answer in Turkish.', 'Our colors are black and white.', path.join(projectFilesDir(data, p.id), 'long.txt')]) expect(prompt).toContain(part)
    expect(chatProjectContext(settings, data, chat(folder('b')))).toBeUndefined()
  })
})

describe('projects in settings', () => {
  it('stay on this machine: not exported, kept on import and reset', () => {
    const s: Settings = { ...before([folder('a')]), projects: [newProject({ name: 'Mine', instructions: 'private' })] }
    expect(JSON.stringify(exportSettings(s))).not.toContain('private')
    const r = importSettings({ appearance: { theme: 'dark' }, projects: [] }, s)
    expect(r.ok && r.settings.projects.map((p) => p.name)).toEqual(['Mine'])
    expect(resetSettings(s).projects).toEqual(s.projects)
  })

  it('drops a damaged project instead of losing every setting', () => {
    const good = newProject({ name: 'Good' })
    const s = parseSettings({ appearance: { theme: 'light', colorThemes: true }, projects: [good, { name: 5 }, null] })
    expect(s.projects.map((p) => p.name)).toEqual(['Good'])
    expect(s.appearance.theme).toBe('light')
  })

  it('moves the old Sepia theme to Light', () => {
    expect(parseSettings({ appearance: { theme: 'sepia', colorThemes: true } }).appearance.theme).toBe('light')
  })
})
