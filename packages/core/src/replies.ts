// Quick replies: when a message ends in a question that a word or two answers, the answers to show
// as buttons. Read from the text alone, so it costs nothing; better none than a wrong one. A tap
// sends the words as an ordinary message: it never stands for an approval.

/** Longest answer that still fits a button. */
const LONG = 48
const MAX = 5

/** Yes-or-no questions, by how they open or close, with the answers in that language. */
const YES_NO: { ask: RegExp; answers: [string, string] }[] = [
  { ask: /^(?:so,? |ok(?:ay)?,? |now,? )?(?:should|shall|may|can|could) (?:i|we)\b|^(?:do|would) you (?:want|like|prefer)\b(?!.* or )|^(?:want|like) me to\b|^(?:does|is|are) (?:that|this|it|these|you|everything)\b/i, answers: ['Yes', 'No'] },
  // Turkish: "Düzelteyim mi?", "ister misiniz?", "uygun mu?"
  { ask: /(?:ay[ıi]m|ey[iı]m|al[ıi]m|el[iı]m) m[ıi]$|\bister mi(?:sin|siniz)$|\b(?:uygun|tamam|olur|doğru) mu?(?:dur)?$|\btamam mı$|\bolur mu$/i, answers: ['Evet', 'Hayır'] },
  // Azerbaijani: "Düzəldimmi?", "istəyirsinizmi?", "edək?"
  { ask: /istəyirs(?:ən|iniz)(?:mi)?$|(?:ım|im|um|üm)m[ıiuü]$|(?:uyğundur|düzdür|olar)m?[ıiuü]?$|^(?:davam )?(?:edim|edək|başlayım)$/i, answers: ['Bəli', 'Xeyr'] },
  { ask: /^(?:хотите|хочешь|мне)(?=[\s,]).*(?:чтобы|ть)|^(?:могу ли|можно|нужно ли|стоит ли|продолжить|исправить|начать|удалить|добавить|сделать)(?=\s|$)(?!.* или )/i, answers: ['Да', 'Нет'] },
]

const plain = (s: string) =>
  s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim()

/** One line of a list ("1. **Name:** what it is"), as the answer it stands for. */
function choice(line: string): string | null {
  const body = /^\s*(?:[-*•]|\d+[.)]|[A-Ea-e][.)])\s+(.*)$/.exec(line)?.[1]
  if (!body) return null
  const name = /^(\*\*|__)(.+?)\1/.exec(body)?.[2] ?? body.split(/:\s|\s[–—-]\s/)[0]
  const text = plain(name).replace(/[:.,;]+$/, '')
  return text && text.length <= LONG && !text.endsWith('?') ? text : null
}

export function quickReplies(message: string): string[] {
  // Code and quotes aren't the question.
  const text = message.replace(/```[\s\S]*?(?:```|$)/g, '\n').replace(/^>.*$/gm, '').trim()
  const lines = text.split('\n').map((l) => l.trimEnd())
  const last = lines.findLastIndex((l) => l.trim())
  if (last < 0) return []
  const isItem = (l: string) => /^\s*(?:[-*•]|\d+[.)]|[A-Ea-e][.)])\s+\S/.test(l)

  // The question last, or right above a closing list of choices.
  let at = last
  if (isItem(lines[last])) {
    while (at >= 0 && (isItem(lines[at]) || !lines[at].trim())) at--
    if (at < 0 || !/[?？:]\s*$/.test(plain(lines[at])) || !/\?/.test(lines[at])) return []
    return choices(lines.slice(at + 1))
  }
  const sentence = plain(lines[last]).split(/(?<=[.!?…])\s+/).at(-1)!
  if (!sentence.endsWith('?') || isItem(lines[last])) return []
  const question = sentence.slice(0, -1).trim()

  // "Which one?" under a list: its items. (Any other question under a list is about something else.)
  if (/^(?:so,? )?(?:which|what would you|what do you prefer|pick)\b|^hangi|^hans[ıi]|^как(?:ой|ую|ое|ие)\b|^что выбра/i.test(question) || /\b(?:which|hangisi|hansı)\b/i.test(question)) {
    let end = last - 1
    while (end >= 0 && !lines[end].trim()) end--
    let start = end
    while (start >= 0 && (isItem(lines[start]) || !lines[start].trim())) start--
    if (end >= 0 && isItem(lines[end])) return choices(lines.slice(start + 1, end + 1))
  }
  // "Dark or light?", "Tabs, or spaces?": two bare options.
  const either = /^([\p{L}\d][\p{L}\d .+#-]{0,24}?),? (?:or|yoksa|və ya|yaxud|или) ([\p{L}\d][\p{L}\d .+#-]{0,24})$/iu.exec(question)
  if (either && ![either[1], either[2]].some((x) => x.trim().split(/\s+/).length > 3)) return [either[1], either[2]].map((x) => x.trim())
  if (question.length > 200) return []
  return YES_NO.find((x) => x.ask.test(question))?.answers ?? []
}

function choices(lines: string[]): string[] {
  const items = lines.filter((l) => l.trim())
  const out = items.map(choice)
  if (out.length < 2 || out.length > MAX || out.some((x) => !x)) return []
  return new Set(out).size === out.length ? (out as string[]) : []
}
