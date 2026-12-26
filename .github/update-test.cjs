const { spawn, execSync } = require('node:child_process'), fs = require('node:fs'), http = require('node:http'), path = require('node:path'), os = require('node:os')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rel = path.resolve('release/0.0.5-alpha')
for (const f of fs.readdirSync(rel)) if (/-mac\.yml$/.test(f)) { console.log('---', f); console.log(fs.readFileSync(path.join(rel, f), 'utf8')); fs.copyFileSync(path.join(rel, f), path.join(rel, 'latest-mac.yml.tmp')) }
fs.renameSync(path.join(rel, 'latest-mac.yml.tmp'), path.join(rel, 'latest-mac.yml'))
http.createServer((q, r) => { const f = path.join(rel, path.basename(decodeURIComponent(q.url.split('?')[0]))); console.log('asked for', q.url); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-length': fs.statSync(f).size }); fs.createReadStream(f).pipe(r) }).listen(8099)
const app = '/Applications/Nino.app'
execSync(`rm -rf ${app} && ditto release/0.0.4-alpha/mac-arm64/Nino.app ${app}`)
const version = () => { try { return execSync(`/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' ${app}/Contents/Info.plist`).toString().trim() } catch { return '(none)' } }
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nino-'))
;(async () => {
  console.log('installed', version())
  const child = spawn(app + '/Contents/MacOS/Nino', ['--remote-debugging-port=9333'], { env: { ...process.env, HARNESS_DATA_DIR: data, XB_TELEMETRY: '0' }, stdio: 'inherit' })
  let gone = false; child.on('exit', (c, s) => { gone = true; console.log('first app ended', c, s) })
  let page; for (let i = 0; i < 100 && !page; i++) { await sleep(500); page = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).then((l) => l.find((t) => t.type === 'page' && !t.url.includes('quick'))).catch(() => null) }
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => (ws.onopen = ok))
  let id = 0; const wait = new Map(); ws.onmessage = (m) => { const r = JSON.parse(m.data); wait.get(r.id)?.(r) }
  const js = (expression) => new Promise((ok) => { wait.set(++id, (r) => ok(r.result?.result?.value ?? r.result?.exceptionDetails?.text)); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })) })
  await js(`window.__s = []; window.harness.onEvent((e) => e.type === 'update' && window.__s.push(JSON.stringify(e.status))); 1`)
  await js(`window.harness.app.checkForUpdates().then(() => 1)`)
  let seen = ''; for (let i = 0; i < 240; i++) { await sleep(500); seen = String(await js(`window.__s.filter((x) => !x.includes('downloading')).join(' ')`)); if (/ready|manual|error/.test(seen)) break }
  console.log('statuses', seen)
  if (!/"ready"/.test(seen)) throw new Error('no update ready')
  js(`window.harness.app.installUpdate()`)
  const t = Date.now(); while (version() !== '0.0.5-alpha' && Date.now() - t < 120000) await sleep(1000)
  console.log('after', Math.round((Date.now() - t) / 1000), 's: installed', version(), 'first ended', gone)
  await sleep(8000)
  console.log('running:\n' + execSync('ps ax -o pid,command | grep "Nino.app/Contents/MacOS/Nino" | grep -v grep || true'))
  execSync(`codesign --verify --deep --strict ${app}`)
  const ok = version() === '0.0.5-alpha' && gone && /MacOS\/Nino/.test(execSync('ps ax -o command | grep "Nino.app/Contents/MacOS/Nino" | grep -v grep || true').toString())
  console.log(ok ? 'UPDATED AND REOPENED' : 'FAILED'); process.exitCode = ok ? 0 : 1
})().catch((e) => { console.log('FAILED', e.message, version()); process.exitCode = 1 }).finally(() => { for (const f of fs.existsSync(data + '/logs') ? fs.readdirSync(data + '/logs') : []) console.log('--- log', f, '\n' + fs.readFileSync(path.join(data, 'logs', f), 'utf8').split('\n').filter((l) => /updat|error|quit/i.test(l)).join('\n')); process.exit() })
