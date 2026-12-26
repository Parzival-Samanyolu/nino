import type { Lang, Message } from '@harness/core/i18n'
import { CATALOGS, type Catalog, type MessageKey } from './catalog'

// The app goes by the name of the character you choose. The messages are written with Nino's name;
// for Ali each one is read with his, with the endings that go with it in each language.

/** Here the name is the one the system, ChatGPT or GitHub knows the app by, and that stays. */
const FIXED = new Set<MessageKey>(['main.menu.github', 'main.error.micOff', 'settings.notes.appleHint', 'settings.gateways.automationStep2', 'settings.gateways.diskStep2', 'settings.chatgpt.notRevoked'])

const RULES: Record<Lang, [RegExp, string][]> = {
  en: [],
  tr: [
    [/Nino([’'])yu\b/g, 'Ali$1yi'],
    [/Nino([’'])ya\b/g, 'Ali$1ye'],
    [/Nino([’'])nun\b/g, 'Ali$1nin'],
    [/Nino([’'])dan\b/g, 'Ali$1den'],
    [/Nino([’'])da\b/g, 'Ali$1de'],
  ],
  az: [
    [/Nino-nun\b/g, 'Ali-nin'],
    [/Nino-nu\b/g, 'Ali-ni'],
    [/Nino-ya\b/g, 'Ali-yə'],
    [/Nino-dan\b/g, 'Ali-dən'],
    [/Nino-da\b/g, 'Ali-də'],
  ],
  ru: [
    [/занята Nino/g, 'занят Ali'],
    [/Nino должна/g, 'Ali должен'],
    [/Она хранит/g, 'Он хранит'],
    [/Nino открыта/g, 'Ali открыт'],
    [/Nino подключена/g, 'Ali подключён'],
    [/Nino сама/g, 'Ali сам'],
  ],
}

export function forAli(lang: Lang, text: string): string {
  if (!text.includes('Nino')) return text
  for (const [from, to] of RULES[lang]) text = text.replace(from, to)
  return text.replace(/\bNino\b/g, 'Ali')
}

let ali: Record<Lang, Catalog> | null = null

/** The messages as the character you chose says them. */
export function catalogsFor(character: string | null | undefined): Record<Lang, Catalog> {
  if (character !== 'ali') return CATALOGS
  return (ali ??= Object.fromEntries(
    Object.entries(CATALOGS).map(([lang, catalog]) => {
      const say = (s: string) => forAli(lang as Lang, s)
      const read = (m: Message): Message => (typeof m === 'string' ? say(m) : (Object.fromEntries(Object.entries(m).map(([k, v]) => [k, say(v as string)])) as unknown as Message))
      return [lang, Object.fromEntries(Object.entries(catalog).map(([key, m]) => [key, FIXED.has(key as MessageKey) ? m : read(m as Message)]))]
    }),
  ) as Record<Lang, Catalog>)
}
