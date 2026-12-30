import { DRESS_VARS, type Dress } from '@harness/core/themes'

// Settings search is tested without a page, so nothing here may touch one on import then.
const root = typeof document !== 'undefined' ? document.documentElement : (null as unknown as HTMLElement)
let worn = 0
let last = ''

/** What the page wears now, so the same thing isn't put on twice. */
export const wears = (theme: string, dress: Dress | null) => last === `${theme} ${dress ? JSON.stringify(dress) : ''}`

/** Paints the page: black and white from styles.css, and a color theme's variables over it. */
export function wear(theme: string, dress: Dress | null) {
  if (wears(theme, dress)) return
  last = `${theme} ${dress ? JSON.stringify(dress) : ''}`
  root.dataset.theme = theme
  for (const name of DRESS_VARS) {
    const value = dress?.vars[name]
    if (value) root.style.setProperty(name, value)
    else root.style.removeProperty(name)
  }
  if (dress) {
    root.dataset.look = dress.id
    root.dataset.parts = dress.parts
  } else {
    delete root.dataset.look
    delete root.dataset.parts
  }
  // For what reads colors itself (the terminal): two color themes can share everything else.
  root.dataset.worn = String(++worn)
}

/** What main passed in the address, for the time before settings arrive. */
export function wearFromAddress() {
  const q = new URLSearchParams(location.search)
  const theme = q.get('theme')
  const plain = theme && /^(dark|light|oled|contrast)$/.test(theme) ? theme : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  let dress: Dress | null = null
  try {
    dress = JSON.parse(q.get('dress') ?? 'null')
  } catch {
    /* black and white until settings arrive */
  }
  wear(plain, dress?.vars ? dress : null)
}
