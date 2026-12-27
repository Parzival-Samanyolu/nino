// On a Mac: a published version in /Applications finds, takes and installs the published update by itself.
const { spawn, execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const [, , from, to] = process.argv
const APP = process.argv[4]
const EXE = fs.readdirSync(`${APP}/Contents/MacOS`)[0]
const data = fs.mkdtempSync('/tmp/nino-data-')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const version = () => spawnSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', `${APP}/Contents/Info.plist`], { encoding: 'utf8' }).stdout.trim()
const requirement = () => execFileSync('codesign', ['-d', '-r-', APP], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const log = () => (fs.existsSync(`${data}/logs`) ? fs.readdirSync(`${data}/logs`).map((f) => fs.readFileSync(`${data}/logs/${f}`, 'utf8')).join('') : '')
const until = async (what, fn, ms) => { for (const end = Date.now() + ms; !fn(); await sleep(1000)) if (Date.now() > end) throw new Error(`Waited too long for ${what}`) }
async function main() {
  fs.writeFileSync(`${data}/settings.json`, JSON.stringify({ app: { onboarded: true } }))
  console.log(`installed ${version()} | ${requirement()}`)
  if (version() !== from) throw new Error('Not the version to start from')
  const app = spawn(`${APP}/Contents/MacOS/${EXE}`, ['--remote-debugging-port=9371'], { env: { ...process.env, HARNESS_DATA_DIR: data, XB_TELEMETRY: '0' }, stdio: 'ignore' })
  let gone = false
  app.on('exit', () => (gone = true))
  await until('the download', () => /Update downloaded|"level":"error"/.test(log()), 240_000)
  if (!/Update downloaded/.test(log())) throw new Error('It could not take the update')
  await sleep(3000)
  const page = (await (await fetch('http://127.0.0.1:9371/json')).json()).find((t) => t.type === 'page' && !/quick|panel/.test(t.url))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  // The same call that the app's own "Restart to update" button makes.
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'window.harness.app.installUpdate()' } }))
  await until('the old one to close', () => gone, 90_000)
  await until('the new one in its place', () => version() === to, 120_000)
  execFileSync('codesign', ['--verify', '--deep', '--strict', APP], { stdio: 'inherit' })
  console.log(`installed ${version()} | ${requirement()}`)
  await sleep(12_000)
  console.log('running:', spawnSync('pgrep', ['-fl', `Contents/MacOS/${EXE}`], { encoding: 'utf8' }).stdout.trim() || 'no')
  if (version() !== to) throw new Error('The update did not stay')
  console.log('ok  updated itself')
}
main().catch((e) => { console.error(`FAILED  ${e.message}`); process.exitCode = 1 }).finally(() => { console.log(log().split('\n').filter((l) => /updater|Started/.test(l)).map((l) => l.slice(0, 260)).join('\n')); spawnSync('pkill', ['-f', `Contents/MacOS/${EXE}`]); setTimeout(() => process.exit(), 500) })
