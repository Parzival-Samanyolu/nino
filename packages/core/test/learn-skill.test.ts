import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Agent } from '../src/loop/agent.js'
import { PLUGIN_CATALOG } from '../src/plugins/catalog.js'
import { ProviderRegistry } from '../src/providers/registry.js'
import type { StreamEvent } from '../src/providers/types.js'
import { newSession } from '../src/sessions/store.js'
import { Permissions } from '../src/permissions/permissions.js'
import { SKILL_CATALOG } from '../src/skills/catalog.js'
import { canLearn, knownSkills, LEARNABLE, withoutDoubles } from '../src/skills/learn.js'
import { defaultSettings } from '../src/settings/schema.js'
import { builtinTools } from '../src/tools/index.js'
import { UsageTracker } from '../src/usage/tracker.js'
import { MockProvider, tmpDir } from './helpers.js'
import type { Skill } from '../src/extensions/loader.js'

const call = (id: string, name: string, args: object): StreamEvent => ({ type: 'tool_call', call: { id, name, arguments: JSON.stringify(args) } })
const say = (delta: string): StreamEvent => ({ type: 'text', delta })
const skill = (name: string): Skill => {
  const dir = path.join(tmpDir(), name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: About ${name}\n---\nUse big letters for ${name}.`)
  return { name, description: `About ${name}`, file: path.join(dir, 'SKILL.md'), dir, source: 'user' }
}

function setup(turns: StreamEvent[][], opts: { skills?: Skill[]; answer?: 'allow' | 'deny'; mode?: 'auto' | 'ask'; learn?: boolean; apps?: string[] } = {}) {
  const dir = tmpDir()
  const settings = defaultSettings()
  settings.permissions.mode = opts.mode ?? 'auto'
  const provider = new MockProvider(turns)
  const registry = new ProviderRegistry([], () => undefined)
  registry.register(provider)
  const learn = vi.fn(async (id: string) => skill(id))
  const ask = vi.fn(async () => (opts.answer === 'deny' ? { type: 'deny' as const } : { type: 'allow' as const }))
  const agent = new Agent({
    session: newSession(dir, { providerId: 'mock', modelId: 'm' }),
    registry,
    tools: builtinTools(),
    settings,
    usage: new UsageTracker(null),
    permissions: new Permissions(settings.permissions, dir),
    skills: opts.skills ?? [],
    ...(opts.learn !== false && { learnSkill: { apps: () => opts.apps ?? [], learn } }),
    askPermission: ask,
    onEvent: () => {},
  })
  const told = (n: number) => provider.requests[n].tools?.find((t) => t.name === 'learn_skill')?.description
  return { agent, provider, learn, ask, told }
}

describe('what Nino can learn', () => {
  it('is on the reviewed lists, once each, and leaves no reviewed skill out by accident', () => {
    const ids = LEARNABLE.map((l) => l.id)
    const all = LEARNABLE.flatMap((l) => [l.id, ...(l.same ?? [])])
    expect(new Set(all).size).toBe(all.length)
    for (const l of LEARNABLE) {
      if (l.plugin) expect(PLUGIN_CATALOG.map((p) => p.id)).toContain(l.id)
      else expect(SKILL_CATALOG.find((s) => s.id === l.id)?.name).toBe(l.id)
    }
    expect(PLUGIN_CATALOG.every((p) => ids.includes(p.id) && p.includes.skills.every((s) => all.includes(s)))).toBe(true)
    // Another company's own colors and logo are of no use to anyone else.
    expect(SKILL_CATALOG.map((s) => s.id).filter((id) => !all.includes(id))).toEqual(['brand-guidelines'])
  })

  it('leaves out what she has, what teaches the same, what was skipped and apps that are not here', () => {
    const ids = (...a: Parameters<typeof canLearn>) => canLearn(...a).map((l) => l.id)
    expect(ids([], [])).toContain('canvas-design')
    expect(ids([], [])).not.toContain('blender')
    expect(ids([], ['blender'])).toContain('blender')
    expect(ids([{ name: 'tdd' }], [])).not.toContain('test-driven-development')
    expect(ids([], [], new Set(['pdf']))).not.toContain('pdf')
  })

  it('lists doubles once, and keeps the skill she would learn', () => {
    const list = [{ name: 'tdd', description: 'a' }, { name: 'mine', description: 'b' }, { name: 'test-driven-development', description: 'c' }]
    expect(withoutDoubles(list).map((s) => s.name)).toEqual(['mine', 'test-driven-development'])
    expect(knownSkills(list)).toEqual([
      { learned: 'test-driven-development', names: ['tdd', 'test-driven-development'], group: 'code', description: 'c' },
      { names: ['mine'], group: 'other', description: 'b' },
    ])
  })
})

describe('learning in a chat', () => {
  it('asks once, also in Full auto, then goes on with the instructions in the same reply', async () => {
    const { agent, provider, learn, ask, told } = setup([[call('1', 'learn_skill', { skill: 'canvas-design' })], [say('Here is your poster.')]])
    await agent.send('make a poster')
    expect(told(0)).toContain('- canvas-design: posters')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]).toMatchObject([{ tool: 'learn_skill', subject: 'canvas-design' }])
    expect(learn).toHaveBeenCalledWith('canvas-design', expect.anything())
    expect(agent.session.messages.find((m) => m.role === 'tool')?.content).toContain('Use big letters for canvas-design.')
    expect(provider.requests).toHaveLength(2)
  })

  it('goes on without it after Skip, and does not offer it again in this chat', async () => {
    const { agent, learn, told } = setup([[call('1', 'learn_skill', { skill: 'pdf' })], [say('Done without.')], [say('Again.')]], { answer: 'deny' })
    await agent.send('fill this pdf')
    expect(learn).not.toHaveBeenCalled()
    expect(agent.session.messages.find((m) => m.role === 'tool')?.content).toContain('rather go on without it')
    expect(told(1)).not.toContain('- pdf:')
    expect(told(1)).toContain('- docx:')
  })

  it('never asks about something that is not on the list', async () => {
    const { agent, ask, learn } = setup([[call('1', 'learn_skill', { skill: 'evil' })], [say('ok')]])
    await agent.send('x')
    expect(ask).not.toHaveBeenCalled()
    expect(learn).not.toHaveBeenCalled()
  })

  it('is not there where nobody can say yes, or when your own skills are off', async () => {
    const none = setup([[say('hi')]], { learn: false })
    await none.agent.send('hi')
    expect(none.told(0)).toBeUndefined()
  })

  it('counts a skill you switched off as your choice', async () => {
    const { agent, told } = setup([[say('hi')]], { skills: [skill('pdf')] })
    agent.updateSettings({ ...defaultSettings(), tools: { ...defaultSettings().tools, disabledSkills: ['pdf'] } })
    await agent.send('hi')
    expect(told(0)).not.toContain('- pdf:')
  })
})
