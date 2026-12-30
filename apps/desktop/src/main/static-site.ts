import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.xml': 'text/xml; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
}

/** The file of `root` an address asks for, or null: nothing outside it (a link included), and no hidden files. */
export function fileFor(root: string, pathname: string): string | null {
  let rel: string
  try {
    rel = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (rel.includes('\0') || rel.includes('\\') || rel.split('/').some((p) => p.startsWith('.'))) return null
  try {
    const base = fs.realpathSync(root)
    let file = fs.realpathSync(path.join(base, rel))
    if (fs.statSync(file).isDirectory()) file = fs.realpathSync(path.join(file, 'index.html'))
    const inside = path.relative(base, file)
    if (inside.startsWith('..') || path.isAbsolute(inside) || inside.split(path.sep).some((p) => p.startsWith('.'))) return null
    return fs.statSync(file).isFile() ? file : null
  } catch {
    return null
  }
}

/** Serves one folder to this computer only, on a port of its own. */
export async function serveFolder(root: string): Promise<{ origin: string; close: () => void }> {
  let host = ''
  const server = http.createServer((req, res) => {
    const end = (code: number) => res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }).end(http.STATUS_CODES[code])
    // Another site can point a name of its own at this address; it doesn't get in by that name.
    if (req.headers.host !== host) return end(403)
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(405)
    const { pathname } = new URL(req.url ?? '/', `http://${host}`)
    const file = fileFor(root, pathname)
    if (!file) return end(404)
    // Links inside a folder's page are read from the folder.
    if (!pathname.endsWith('/') && path.basename(file) === 'index.html' && !/index\.html$/.test(pathname)) return void res.writeHead(302, { location: `${pathname}/` }).end()
    const { size } = fs.statSync(file)
    const head = { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' }
    // Sound and video ask for parts.
    const part = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    let start = 0
    let stop = size - 1
    if (part && size) {
      if (part[1]) (start = Number(part[1])), (stop = part[2] ? Math.min(Number(part[2]), stop) : stop)
      else start = Math.max(0, size - Number(part[2]))
      if (start > stop) return void res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
      res.writeHead(206, { ...head, 'content-length': stop - start + 1, 'content-range': `bytes ${start}-${stop}/${size}` })
    } else res.writeHead(200, { ...head, 'content-length': size })
    if (req.method === 'HEAD' || !size) return void res.end()
    fs.createReadStream(file, { start, end: stop }).on('error', () => res.destroy()).pipe(res)
  })
  await new Promise<void>((ok, bad) => server.once('error', bad).listen(0, '127.0.0.1', ok))
  // It never keeps the app open.
  server.unref()
  host = `127.0.0.1:${(server.address() as { port: number }).port}`
  return { origin: `http://${host}`, close: () => (server.close(), server.closeAllConnections()) }
}
