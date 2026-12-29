import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'

/** How long the app has to be quiet first. */
const QUIET = 15_000

let timer: NodeJS.Timeout | null = null
let gc: (() => void) | null = null

/**
 * Gives memory back once the app has been quiet for a while. Opening or summarizing a long chat
 * leaves tens of megabytes behind that V8 would keep until it needs the room.
 */
export function tidySoon() {
  if (timer) return void timer.refresh()
  timer = setTimeout(() => {
    timer = null
    try {
      if (!gc) {
        setFlagsFromString('--expose-gc')
        gc = runInNewContext('gc') as () => void
      }
      gc()
    } catch {
      /* only a courtesy */
    }
  }, QUIET)
  timer.unref()
}
