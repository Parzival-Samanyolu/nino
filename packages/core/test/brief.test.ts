import { describe, expect, it } from 'vitest'
import { briefContext, type TaskItem } from '../src/index.js'

const at = (h: number, m = 0) => new Date(2026, 11, 26, h, m)

describe("the morning brief's task list", () => {
  const item = (title: string, state: TaskItem['state'], hoursAgo = 1, runId?: string): TaskItem => ({ sessionId: title, title, state, at: at(8).getTime() - hoursAgo * 3_600_000, runId })
  it('says what waits, what runs and what ended since yesterday, without its own runs', () => {
    const text = briefContext({ needsYou: [item('Pay page', 'approval')], working: [], done: [item('Dark theme', 'done', 5), item('Old', 'done', 30), item('Cart', 'failed'), item('Morning brief', 'done', 2, 'r1')] }, at(8).getTime(), (x) => x.runId === 'r1')
    expect(text).toContain('Waiting for the user:\n- Pay page (needs an OK)')
    expect(text).toContain('Being worked on: nothing')
    expect(text).toContain('- Dark theme (done)\n- Cart (did not finish)')
    expect(text).not.toMatch(/Old|Morning brief/)
  })
})
