import fs from 'node:fs'
import { MAX_PRICE_BYTES } from './price-check.js'
import { usePrices } from './prices.js'

/**
 * The newest price list. A job in Nino's repository (.github/workflows/prices.yml) checks it daily and
 * puts it on this branch. Getting it is a plain download: nothing about you, your models or your use
 * goes along.
 */
export const PRICES_URL = 'https://raw.githubusercontent.com/Parzival-Samanyolu/nino/prices/prices.json'
const DAY_MS = 86_400_000

/** Keeps the price list current between versions of the app: once a day, and kept on disk for when there's no network. */
export class PriceUpdates {
  private asked = 0
  private running: Promise<boolean> | null = null

  constructor(private readonly o: { file: string; fetch?: typeof fetch; onChange?: () => void; now?: () => number }) {
    try {
      const saved = JSON.parse(fs.readFileSync(o.file, 'utf8')) as { asked?: unknown; prices?: unknown }
      if (typeof saved.asked === 'number' && saved.asked <= this.now()) this.asked = saved.asked
      usePrices(saved.prices, this.now())
    } catch {
      /* none yet: the app's own list serves */
    }
  }

  private now(): number {
    return this.o.now?.() ?? Date.now()
  }

  /** Looks for a newer list if the last look was over a day ago. */
  async daily(): Promise<boolean> {
    return this.now() - this.asked < DAY_MS ? false : this.update()
  }

  /** Looks now. True when a newer list is in use; anything wrong with it leaves the prices as they were. */
  update(): Promise<boolean> {
    return (this.running ??= this.load().finally(() => (this.running = null)))
  }

  private async load(): Promise<boolean> {
    try {
      const res = await (this.o.fetch ?? fetch)(PRICES_URL, { signal: AbortSignal.timeout(15_000), credentials: 'omit' })
      if (!res.ok) {
        if (res.status === 404) this.asked = this.now()
        return false
      }
      const text = await res.text()
      if (text.length > MAX_PRICE_BYTES) return false
      const prices: unknown = JSON.parse(text)
      if (!usePrices(prices, this.now())) return false
      this.asked = this.now()
      fs.writeFileSync(this.o.file, JSON.stringify({ asked: this.asked, prices }))
      this.o.onChange?.()
      return true
    } catch {
      return false // Offline, or not a list: the next look may do better.
    }
  }
}
