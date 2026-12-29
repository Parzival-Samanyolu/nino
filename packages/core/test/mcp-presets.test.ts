import { describe, expect, it } from 'vitest'
import { makesMedia } from '../src/mcp/manager.js'
import { MCP_PRESETS, presetServer } from '../src/mcp/presets.js'
import { McpServerSchema } from '../src/settings/schema.js'

describe('MCP presets', () => {
  it('are valid server configs', () => {
    for (const p of MCP_PRESETS) expect(McpServerSchema.parse(p.server)).toEqual(p.server)
  })

  it('picks a free id when the preset id is taken', () => {
    const github = MCP_PRESETS.find((p) => p.id === 'github')!
    expect(presetServer(github, []).id).toBe('github')
    expect(presetServer(github, [{ ...github.server }]).id).toBe('github-2')
    expect(presetServer(github, []).enabled).toBe(false)
  })
})

describe('tools of online services that make media', () => {
  const http = { id: 'x', name: 'x', enabled: true, transport: 'http' as const, url: 'https://x.test/mcp', headers: {} }
  it('are paid for, so they ask every time', () => {
    for (const n of ['text_to_speech', 'generate_image', 'createVideo', 'generate_ai_video', 'compose_music', 'image-to-video', 'text_to_sound_effects']) expect(makesMedia(http, n), n).toBe(true)
    for (const n of ['create_issue', 'list_images', 'get_video', 'search', 'make_audience_list']) expect(makesMedia(http, n), n).toBe(false)
    expect(makesMedia({ id: 'b', name: 'b', enabled: true, transport: 'stdio', command: 'blender', args: [], env: {} }, 'render_image')).toBe(false)
  })
})
