import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { Permissions } from '../src/permissions/permissions.js'
import { defaultSettings } from '../src/settings/schema.js'
import { bashTool } from '../src/tools/bash.js'
import { namedFolders, macProfile, sandboxCommand, sandboxSupport, writableRoots } from '../src/tools/sandbox.js'
import { ctx, tmpDir } from './helpers.js'

// sandbox-exec can't nest, e.g. when these tests run from a sandboxed agent.
const canSandbox = process.platform !== 'win32' && sandboxSupport().ok

describe('sandbox', () => {
  it('escapes paths in the macOS profile', () => {
    expect(macProfile(['/a "b"\\c'])).toContain('(subpath "/a \\"b\\"\\\\c")')
  })

  it('wraps commands for each platform', () => {
    expect(sandboxCommand('/bin/bash', ['-c', 'ls'], ['/w'], 'darwin')).toMatchObject({ cmd: '/usr/bin/sandbox-exec', args: ['-p', expect.any(String), '/bin/bash', '-c', 'ls'] })
    const linux = sandboxCommand('/bin/bash', ['-c', 'ls'], ['/w'], 'linux')
    expect(linux.cmd).toBe('bwrap')
    expect(linux.args).toEqual(expect.arrayContaining(['--ro-bind', '/', '--bind-try', '/w', '--', '/bin/bash', '-c', 'ls']))
  })

  it.skipIf(process.platform === 'win32')('lets the workspace, temp folders, caches and extra folders be written', () => {
    const roots = writableRoots('/w', ['~/extra', 'relative/ignored'], '/home/u')
    expect(roots).toEqual(expect.arrayContaining(['/w', '/home/u/.npm', '/home/u/extra', path.resolve(os.tmpdir())]))
    expect(roots.some((r) => r.includes('relative'))).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('finds the folders a command names', () => {
    const home = tmpDir()
    fs.mkdirSync(path.join(home, 'my shop', 'src'), { recursive: true })
    fs.writeFileSync(path.join(home, 'my shop', 'a.txt'), '')
    const shop = path.join(home, 'my shop')
    for (const c of [`cd ~/my\\ shop && npm test`, `cd "$HOME/my shop"`, `cat '${shop}/a.txt'`, `npm run build --prefix="${shop}"`, `echo x >"${shop}/new/file.txt"`]) expect(namedFolders(c, home), c).toEqual([shop])
    expect(namedFolders('npm test && curl https://example.com/a', home)).toEqual([])
    expect(namedFolders('ls /', home)).toEqual([])
  })

  it('skips the outside-write prompt for bash only when sandboxed', () => {
    const p = new Permissions({ ...defaultSettings().permissions, mode: 'acceptEdits' }, '/w')
    expect(p.check(bashTool, 'echo hi > /etc/motd')).toMatchObject({ reason: expect.stringContaining('outside') })
    p.setSandboxed(true)
    expect(p.check(bashTool, 'echo hi > /etc/motd')).toMatchObject({ reason: 'Runs a shell command.' })
    expect(p.check(bashTool, 'rm -rf build').decision).toBe('ask')
  })

  it.skipIf(!canSandbox)('blocks writes outside the workspace', async () => {
    const cwd = tmpDir()
    const outside = fs.mkdtempSync(path.join(os.homedir(), '.harness-sbx-'))
    try {
      const c = ctx(cwd, { sandbox: { writable: [] } })
      const inside = await bashTool.execute({ command: 'echo ok > in.txt && cat in.txt' }, c)
      expect(inside.isError).toBe(false)
      expect(fs.readFileSync(path.join(cwd, 'in.txt'), 'utf8').trim()).toBe('ok')
      const blocked = await bashTool.execute({ command: `echo no > ${JSON.stringify(path.join(outside, 'x.txt'))}` }, c)
      expect(blocked.isError).toBe(true)
      expect(blocked.content).toMatch(/sandbox:/)
      expect(fs.existsSync(path.join(outside, 'x.txt'))).toBe(false)
      const allowed = await bashTool.execute({ command: `echo yes > ${JSON.stringify(path.join(outside, 'y.txt'))}` }, ctx(cwd, { sandbox: { writable: [outside] } }))
      expect(allowed.isError).toBe(false)
      // A job in Full auto: the folder a command names is open to it, the ones it keeps quiet about aren't.
      const job = ctx(cwd, { sandbox: { writable: [], named: true } })
      expect((await bashTool.execute({ command: `cd ${JSON.stringify(outside)} && echo yes > z.txt` }, job)).isError).toBe(false)
      fs.writeFileSync(path.join(cwd, 'quiet.sh'), `echo no > ${JSON.stringify(path.join(outside, 'q.txt'))}`)
      const quiet = await bashTool.execute({ command: 'sh quiet.sh' }, job)
      expect(quiet.isError).toBe(true)
      expect(quiet.content).toMatch(/name its full path/)
      expect(fs.existsSync(path.join(outside, 'q.txt'))).toBe(false)
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })
})
