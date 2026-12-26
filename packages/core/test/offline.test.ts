import { afterEach, describe, expect, it } from 'vitest'
import { network, requestWithRetry } from '../src/providers/http.js'

afterEach(() => void (network.online = () => true))

describe('requests while the computer is offline', () => {
  const failing = () => {
    let tries = 0
    const f = (async () => {
      tries++
      throw new Error('getaddrinfo ENOTFOUND')
    }) as unknown as typeof fetch
    return { f, tries: () => tries }
  }

  it('fail at once, so the chat can say so and wait', async () => {
    network.online = () => false
    const { f, tries } = failing()
    await expect(requestWithRetry(f, 'Test', 3, 'https://example.test', {})).rejects.toThrow('Network error')
    expect(tries()).toBe(1)
  })

  it('are tried again while there is a network', async () => {
    const { f, tries } = failing()
    await expect(requestWithRetry(f, 'Test', 1, 'https://example.test', {})).rejects.toThrow('Network error')
    expect(tries()).toBe(2)
  })
})
