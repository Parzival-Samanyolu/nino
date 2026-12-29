import { describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '../src/types.js'
import { Previews } from '../../../apps/desktop/src/main/previews.js'
import { drawnFrom, PAGE, windowStart } from '../../../apps/desktop/src/renderer/src/lib/chat-window.js'

const turn = (n: number, steps = 1): ChatMessage[] => [
  { role: 'user', content: `ask ${n}` },
  ...Array.from({ length: steps }, (_, i): ChatMessage[] => [
    { role: 'assistant', content: '', toolCalls: [{ id: `c${n}-${i}`, name: 'read_file', arguments: '{}' }] },
    { role: 'tool', toolCallId: `c${n}-${i}`, name: 'read_file', content: 'text' },
  ]).flat(),
  { role: 'assistant', content: `answer ${n}` },
]
const chat = (turns: number, steps = 1) => Array.from({ length: turns }, (_, n) => turn(n, steps)).flat()

describe('what a long chat draws', () => {
  it('draws short chats whole', () => {
    expect(windowStart([])).toBe(0)
    expect(windowStart(chat(3))).toBe(0)
  })

  it('starts at something you wrote, a page from the end', () => {
    const messages = chat(100)
    const at = windowStart(messages)
    expect(messages[at]).toMatchObject({ role: 'user' })
    expect(drawnFrom(messages, at)).toBeGreaterThanOrEqual(PAGE)
    expect(drawnFrom(messages, at)).toBeLessThan(PAGE * 2 + 1)
  })

  it('comes to the first message page by page, without leaving any out', () => {
    const messages = chat(100, 3)
    let at = windowStart(messages)
    for (let n = 0; at > 0; n++) {
      const next = windowStart(messages, at)
      expect(next).toBeLessThan(at)
      expect(n).toBeLessThan(50)
      at = next
    }
  })

  it('cuts inside a very long reply, never at a message that shows nothing', () => {
    const messages = chat(2, 400)
    const at = windowStart(messages)
    expect(at).toBeGreaterThan(messages.length - PAGE * 5)
    expect(messages[at].role).toBe('assistant')
  })
})

describe('pictures in a chat', () => {
  const image = { name: 'cat.jpg', mediaType: 'image/jpeg', data: Buffer.from('a big photo').toString('base64') }

  it('go to the window as the address of a small copy, made once and only when shown', () => {
    const shrink = vi.fn(() => ({ data: Buffer.from('small'), mediaType: 'image/jpeg' }))
    const p = new Previews(shrink)
    const m: ChatMessage = { role: 'user', content: 'look', images: [image] }
    const light = p.light(m) as Extract<ChatMessage, { role: 'user' }>
    expect(JSON.stringify(light)).not.toContain(image.data)
    expect(p.light(m)).toEqual(light)
    expect(m.images![0].data).toBe(image.data)
    expect(shrink).not.toHaveBeenCalled()
    const id = (light.images![0] as { preview?: string }).preview!.split('/').pop()!
    expect(p.get(id)!.data.toString()).toBe('small')
    p.get(id)
    expect(shrink).toHaveBeenCalledTimes(1)
    expect(p.get('nope')).toBeNull()
  })

  it('show as they are when they are small already', () => {
    const p = new Previews(() => null)
    const light = p.light({ role: 'user', content: '', images: [image] }) as Extract<ChatMessage, { role: 'user' }>
    expect(p.get((light.images![0] as { preview?: string }).preview!.split('/').pop()!)).toEqual({ data: Buffer.from('a big photo'), mediaType: 'image/jpeg' })
  })

  it('that only the model looks at stay out', () => {
    const light = new Previews(() => null).light({ role: 'tool', toolCallId: 'a', name: 'browser', content: 'ok', images: [image] })
    expect(light).toEqual({ role: 'tool', toolCallId: 'a', name: 'browser', content: 'ok' })
  })
})
