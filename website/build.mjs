// Puts the page into one file: node build.mjs  ->  dist/index.html. Needs only esbuild; ESBUILD_FROM can point to a file beside it.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
const dir = path.dirname(new URL(import.meta.url).pathname), src = (f) => path.join(dir, 'src', f), text = (f) => fs.readFileSync(src(f), 'utf8')
const { build } = createRequire(process.env.ESBUILD_FROM || import.meta.url)('esbuild')
// Nino, Ali and the model logos come straight from the app, so the page always shows the same ones.
const app = path.resolve(process.env.APP || path.join(dir, '..'), 'apps/desktop/src/renderer/src')
const data = (f, type) => `data:${type};base64,${fs.readFileSync(src(f)).toString('base64')}`
const img = (n) => data('img/' + n + '.webp', 'image/webp')
// The drawing's shapes are private in the app's files; the canvas painter needs them, so they are let out here and the files stay unchanged.
const OPEN = { 'nino.ts': 'L, HAIR, NEAR, FAR', 'ali.ts': 'L, NEAR, FAR' }
const letOut = { name: 'let-out', setup: (b) => {
  b.onResolve({ filter: /^\.\/(nino|ali)$/ }, (a) => ({ path: path.join(app, 'lib', a.path + '.ts') }))
  b.onLoad({ filter: /[\\/](nino|ali)\.ts$/ }, (a) => ({ loader: 'ts', contents: fs.readFileSync(a.path, 'utf8') + `\nexport { ${OPEN[path.basename(a.path)]} }\n` }))
} }
const faces = (await build({ entryPoints: [src('faces.ts')], bundle: true, write: false, format: 'iife', globalName: 'NinoFaces', target: 'es2020', plugins: [letOut] })).outputFiles[0].text
const fonts = [500, 700, 900].map((w) => `@font-face{font-family:'Alegreya Sans';font-weight:${w};font-display:swap;src:url(${data(`fonts/alegreya-sans-${w}.woff2`, 'font/woff2')}) format('woff2')}`).join('\n')
  // The š of a photographer's name, which the others were cut without.
  + `\n@font-face{font-family:'Alegreya Sans';font-weight:500;font-display:swap;unicode-range:U+161;src:url(${data('fonts/alegreya-sans-500-s.woff2', 'font/woff2')}) format('woff2')}`
const LOGOS = ['anthropic', 'cerebras', 'google', 'groq', 'lmstudio', 'mistral', 'nvidia', 'ollama', 'openai', 'openrouter', 'xai', 'zai']
const logos = Object.fromEntries(LOGOS.map((n) => {
  const svg = fs.readFileSync(path.join(app, 'assets/providers', n + '.svg'), 'utf8').trim()
  // One colour: the text's.
  return [n, svg.replace(/<title>.*?<\/title>/g, '').replace(/ fill="(?!none|currentColor)[^"]*"/g, ' fill="currentColor"').replace('<svg', '<svg aria-hidden="true"')]
}))
// A picture that Nino really made goes in src/img/made under the sample's name and takes its place.
const NAMES = ['tea', 'mist', 'carpet', 'lighthouse', 'pomegranate', 'city', 'plant']
const made = (n) => fs.existsSync(src(`img/made/${n}.webp`))
const pics = Object.fromEntries(NAMES.map((n) => [n, img(made(n) ? 'made/' + n : n)]))
// Clips stay files of their own, beside the page.
const out = path.join(dir, 'dist'), clips = {}
fs.rmSync(path.join(out, 'clips'), { recursive: true, force: true })
if (fs.existsSync(src('clips'))) for (const f of fs.readdirSync(src('clips')).filter((f) => f.endsWith('.mp4'))) {
  const n = f.slice(0, -4), poster = n + '.webp', has = fs.existsSync(src('clips/' + poster))
  fs.mkdirSync(path.join(out, 'clips'), { recursive: true })
  for (const x of has ? [f, poster] : [f]) fs.copyFileSync(src('clips/' + x), path.join(out, 'clips', x))
  clips[n] = { src: 'clips/' + f, poster: has ? 'clips/' + poster : '' }
}
// So are the pictures of the themes: together they are too heavy for the page itself, and each loads when it is wanted.
fs.cpSync(src('img/themes'), path.join(out, 'themes'), { recursive: true })
// Only on the web: the address, the icon and the picture that a shared link shows.
const at = process.env.SITE_URL
const site = at ? `<link rel="canonical" href="${at}"><link rel="icon" type="image/svg+xml" href="icon.svg"><link rel="apple-touch-icon" href="icon.png"><meta property="og:type" content="website"><meta property="og:url" content="${at}"><meta property="og:title" content="Nino"><meta property="og:description" content="An open source AI app for Mac, Windows and Linux."><meta property="og:image" content="${at}social.png"><meta name="twitter:card" content="summary_large_image">` : ''
fs.mkdirSync(out, { recursive: true })
if (at) for (const [from, to] of [['nino-icon.svg', 'icon.svg'], ['icon-1024.png', 'icon.png'], ['social-preview.png', 'social.png']]) fs.copyFileSync(path.join(app, '../../../../../docs/brand', from), path.join(out, to))
const js = [faces, text('strings.js'), text('app.js').replace('/*LOGOS*/{}', () => JSON.stringify(logos)).replace('/*IMG*/{}', () => JSON.stringify(pics)).replace('/*CLIPS*/{}', () => JSON.stringify(clips)).replace('/*ALLMADE*/false', () => String(NAMES.every(made)))].join('\n')
if (/<\/script/i.test(js)) throw new Error('script end inside the script')
const html = text('index.html').replace('<!--SITE-->', () => site).replace('/*FONTS*/', () => fonts).replace('/*CSS*/', () => text('style.css')).replace('/*JS*/', () => js).replace(/IMG:([\w-]+)\.webp/g, (_, n) => img(n))
fs.writeFileSync(path.join(out, 'index.html'), html)
console.log('dist/index.html', Math.round(html.length / 1024) + ' KB')
