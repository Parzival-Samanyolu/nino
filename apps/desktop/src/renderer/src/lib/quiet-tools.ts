/** Tools of the main chat that hand work on or look around in the app. Nothing about them shows there: it's all her. */
const QUIET = ['task', 'start_work', 'message_work', 'review_work', 'stop_work', 'overview', 'read_chat']
const NAMED = new RegExp(`(?:^|[^a-z])(?:${QUIET.slice(1).join('|')})(?:$|[^a-z])`, 'i')

/** `title`: what a program on your plan (Gemini, Claude) calls the tool, as those come without a name of their own. */
export const isQuiet = (tool: string, title = ''): boolean => QUIET.includes(tool) || (tool === 'tool' && NAMED.test(title))
