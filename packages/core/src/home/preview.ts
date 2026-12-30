import type { Tool } from '../tools/types.js'

// The live preview: a site or a game runs beside the chat while it is worked on, and a click on a
// part of it says what should change. The app starts the program that serves it, so it can stop it
// when nobody looks any more, and start it again.

export interface PreviewWhat {
  /** The page's address on this computer. */
  url?: string
  /** A page that needs no program: an HTML file, or a folder with an index.html. */
  path?: string
  /** What serves the page, as it was started. */
  command?: string
  title?: string
}

export interface PreviewHost {
  /** Shows it and says what came of that; throws when it can't. */
  show(what: PreviewWhat, signal: AbortSignal): Promise<{ content: string; what: PreviewWhat & { title: string } }>
}

export const PREVIEW_TOOL = 'preview'

const LOCAL = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|::1?)$/

/** An address of this computer as a page may be shown from it, or null for any other. */
export function localUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' || !LOCAL.test(u.hostname) || u.username || u.password) return null
  if (u.hostname !== '127.0.0.1') u.hostname = 'localhost'
  return u.href
}

// eslint-disable-next-line no-control-regex
const COLORS = /\x1b\[[0-9;]*m/g

/** The address a server says it runs at, in what it printed. */
export function printedUrl(out: string): string | null {
  const all = out.replace(COLORS, '').match(/http:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?[^\s"'<>),\]]*/g)
  return all ? localUrl(all[0].replace(/[.:]+$/, '')) : null
}

export function previewTool(host: PreviewHost): Tool<PreviewWhat> {
  const text = (description: string) => ({ type: 'string', description })
  return {
    name: PREVIEW_TOOL,
    description: [
      'Shows the user a site, an app or a game in a live preview beside the chat, where they can click a part and say what should change. Use it whenever you build or change something with a page.',
      '- With a dev server: give `command` (such as "npm run dev") and, when you know it, `url`. The app starts it in the workspace folder and keeps it running, so do not start it yourself with bash as well.',
      '- Without one: give `path`, an HTML file or a folder with an index.html.',
      '- A server that runs already: give only its `url` on this computer.',
      '- What you change in the files shows there by itself. Call it again with the same values to read what the server printed since.',
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        command: text('The command that starts the server. It has to keep running.'),
        url: text('The page on this computer, such as http://localhost:5173/'),
        path: text('An HTML file, or a folder with an index.html'),
        title: text('What it is, in a few words, as the user would say it'),
      },
    },
    kind: 'other',
    source: 'builtin',
    // What it starts goes through the rules for commands.
    readOnly: true,
    parse(input) {
      const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
      const get = (k: string) => (typeof o[k] === 'string' && o[k].trim() ? o[k].trim() : undefined)
      const what: PreviewWhat = { url: get('url'), path: get('path'), command: get('command'), title: get('title') }
      if (!what.url && !what.path && !what.command) throw new Error('Give a path, a command or a url.')
      if (what.path && (what.command || what.url)) throw new Error('Give either a path, or a command and its url.')
      if (what.url && !localUrl(what.url)) throw new Error('The preview only shows pages that run on this computer (http://localhost:…). Use the browser for others.')
      return what
    },
    subject: (i) => (i.title ?? i.path ?? i.url ?? i.command ?? '').replace(/\s+/g, ' '),
    async execute(i, ctx) {
      const { content, what } = await host.show(i, ctx.signal)
      return { content, display: { kind: 'preview', ...what } }
    },
  }
}
