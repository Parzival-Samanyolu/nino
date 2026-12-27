// Installs the app that `pnpm dist` packaged on this (throwaway) computer, picks Ali, quits, and looks
// at what the system shows then: the app's icon and name. Then back to Nino, and Windows' uninstaller.
// Only for test machines: it changes /Applications, the Start menu and the desktop.
const { execFileSync, spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

if (!process.env.CI) throw new Error('This installs and removes the app. Run it on a test machine, with CI=1.')
const { version } = require('../package.json')
const release = path.join(__dirname, '..', 'release', version)
const shots = path.join(__dirname, '..', 'release', 'check')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PORT = 9361
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nino-installed-'))
const data = path.join(work, 'data')

async function until(what, fn, ms = 40_000) {
  for (const end = Date.now() + ms; ; await sleep(300)) {
    const v = await Promise.resolve().then(fn).catch(() => null)
    if (v) return v
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`)
  }
}
const check = (what, ok, more = '') => {
  if (!ok) throw new Error(`${what} ${more}`)
  console.log(`ok  ${what}`)
}
const logs = () => (fs.existsSync(path.join(data, 'logs')) ? fs.readdirSync(path.join(data, 'logs')).map((f) => fs.readFileSync(path.join(data, 'logs', f), 'utf8')).join('') : '')

async function run(expression) {
  const page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page' && !/quick|panel/.test(t.url))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)))
  const answer = new Promise((ok) => (ws.onmessage = (m) => ok(JSON.parse(m.data).result?.result?.value)))
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  return Promise.race([answer, sleep(15_000)]).finally(() => ws.close())
}
const env = () => {
  const e = { ...process.env, HARNESS_DATA_DIR: data, XB_TELEMETRY: '0' }
  delete e.ELECTRON_RUN_AS_NODE
  return e
}
const opened = () => until('the window', () => run(`!!window.harness && !!document.querySelector('.rail')`))
const pick = (id) => run(`(async () => { const { settings } = await window.harness.getState(); settings.appearance.character = '${id}'; await window.harness.settings.set(settings); return true })()`)
const closed = (ms = 40_000) => until('the app to end', async () => !(await fetch(`http://127.0.0.1:${PORT}/json`).then(() => true, () => false)), ms)

async function mac() {
  const NINO = '/Applications/Nino.app'
  const ALI = '/Applications/Ali.app'
  const sh = (...a) => spawnSync(a[0], a.slice(1), { encoding: 'utf8', timeout: 60_000 })
  const open = async (app) => (sh('open', '-n', '--env', `HARNESS_DATA_DIR=${data}`, '--env', 'XB_TELEMETRY=0', '-a', app, '--args', `--remote-debugging-port=${PORT}`), opened())
  const quit = async (app) => {
    // Asked the way the Dock asks. Just after a change to the app, macOS can miss the first try.
    for (let i = 0; i < 4; i++) {
      const r = sh('osascript', '-e', `tell application "${app}" to quit`)
      if (r.status) console.log(`    quit: ${r.stderr.trim()}`)
      if (await closed(8000).then(() => true, () => false)) break
      console.log(`    still open, ${logs().includes('"Quitting"') ? 'and quitting' : 'and not asked to quit'}`)
    }
    await closed(1000)
    await sleep(1500)
  }
  const whole = (app) => check(`${path.basename(app)} is still signed and whole`, sh('codesign', '--verify', '--deep', app).status === 0, sh('codesign', '--verify', '--deep', '--verbose=2', app).stderr)
  const icon = (app) => fs.existsSync(path.join(app, 'Icon\r'))
  /** The app itself, not the hidden link that leads to it from its other name. */
  const real = (app) => !!fs.lstatSync(app, { throwIfNoEntry: false })?.isDirectory()
  const hidden = (app) => /\bhidden\b/.test(sh('ls', '-ldO', app).stdout)
  const picture = (file) => {
    const at = path.join(shots, file)
    sh('screencapture', '-x', at)
    if (process.env.PICTURES_IN_LOG) (sh('sips', '-Z', '1100', '-s', 'format', 'jpeg', '-s', 'formatOptions', '55', at, '--out', `${at}.jpg`), console.log(`PIC ${file} ${fs.readFileSync(`${at}.jpg`).toString('base64')}`))
  }
  // The Dock through accessibility, as a person sees it. What it says is printed: another macOS may word its menu differently.
  const dock = (...lines) => { const r = sh('osascript', '-e', 'tell application "System Events" to tell process "Dock"', ...lines.flatMap((l) => ['-e', l]), '-e', 'end tell'); return (r.status ? r.stderr : r.stdout).trim() }
  const tile = 'UI element "Nino" of list 1'
  /** The icon in the Dock, small: how dark it is on its left and right tells the two apart, and one Nino from another version of her. */
  const tileFile = (when) => path.join(shots, `darwin-dock-${when}.png`)
  const tiles = async (when) => {
    await sleep(1500)
    const [x, y, w, h] = dock(`get {position, size} of ${tile}`).split(',').map((n) => Math.round(Number(n)))
    sh('screencapture', '-x', `-R${x},${y},${w},${h}`, tileFile(when))
    if (process.env.PICTURES_IN_LOG && fs.existsSync(tileFile(when))) console.log(`PIC dock-${when}.png ${fs.readFileSync(tileFile(when)).toString('base64')}`)
  }
  // An older version in the Dock, whose place this one takes, is how most people meet it.
  if (process.env.UPDATE_FROM) {
    const dmg = path.join(work, 'old.dmg')
    const v = process.env.UPDATE_FROM
    sh('curl', '-fsSL', '-o', dmg, `https://github.com/Parzival-Samanyolu/nino/releases/download/v${v}/Nino-${v}-mac-universal.dmg`)
    sh('hdiutil', 'attach', '-nobrowse', '-mountpoint', path.join(work, 'dmg'), dmg)
    sh('ditto', path.join(work, 'dmg/Nino.app'), NINO)
    sh('hdiutil', 'detach', path.join(work, 'dmg'))
  } else sh('ditto', path.join(release, 'mac-universal/Nino.app'), NINO)
  await open(NINO)
  dock(`perform action "AXShowMenu" of ${tile}`, 'delay 1', `click menu item "Options" of menu 1 of ${tile}`, 'delay 1', `click menu item "Keep in Dock" of menu 1 of menu item "Options" of menu 1 of ${tile}`)
  await sleep(1000)
  if (process.env.UPDATE_FROM) {
    await quit(NINO)
    fs.rmSync(NINO, { recursive: true })
    sh('ditto', path.join(release, 'mac-universal/Nino.app'), NINO)
    await open(NINO)
    console.log(`    ${process.env.UPDATE_FROM} gave its place to ${version}`)
  }
  await tiles('1-nino')
  check('Nino starts with the icon of the app', !icon(NINO))
  await pick('ali')
  await until('Ali’s icon', () => icon(NINO))
  await quit(NINO)
  check('after quitting it is Ali.app', real(ALI) && !real(NINO), logs().split('\n').filter((l) => l.includes('"look"')).join('\n'))
  check('its old name leads to it, unseen', fs.realpathSync(NINO) === ALI && hidden(NINO))
  whole(ALI)
  await tiles('2-ali')
  console.log(`    pressed: ${dock(`perform action "AXPress" of ${tile}`)}`)
  const pressed = Date.now()
  const up = await until('the app from the Dock', () => /Ali\.app/.test(sh('pgrep', '-fl', 'Contents/MacOS/Nino$').stdout), 45_000).catch(() => false)
  if (!up) {
    picture('darwin-dock-pressed.png')
    console.log(sh('log', 'show', '--last', '55s', '--style', 'compact', '--predicate', 'process == "Dock" OR process == "CoreServicesUIAgent" OR process == "syspolicyd" OR process == "launchservicesd"').stdout.split('\n').filter((l) => /nino|ali\.app|denied|assess/i.test(l)).slice(-40).join('\n'))
  }
  check('the icon kept in the Dock opens it', up)
  console.log(`    after ${Math.round((Date.now() - pressed) / 1000)} s`)
  // That one has a profile of its own, where Nino is chosen, so it must not end by itself: it would take her name back.
  sh('pkill', '-9', '-f', 'Contents/MacOS/Nino')
  await sleep(3000)
  await open(ALI)
  await sleep(3000)
  picture('darwin-installed-ali.png')
  check('Ali.app opens and stays Ali', icon(ALI))
  await quit(ALI)
  check('and keeps its name', real(ALI) && !real(NINO))
  sh('killall', 'Dock')
  await sleep(5000)
  await tiles('3-dock-restarted')
  await open(ALI)
  await pick('nino')
  await until('Nino’s icon', () => !icon(ALI))
  await quit(ALI)
  check('back to Nino.app', real(NINO) && !real(ALI))
  whole(NINO)
  check('with nothing left behind', sh('codesign', '--verify', '--deep', '--strict', NINO).status === 0)
  await tiles('4-back')
  const same = (a, b) => fs.readFileSync(tileFile(a)).equals(fs.readFileSync(tileFile(b)))
  console.log(`    the Dock's picture: Ali ${same('1-nino', '2-ali') ? 'is Nino' : 'differs'}, after its restart ${same('2-ali', '3-dock-restarted') ? 'the same' : 'another'}, back ${same('1-nino', '4-back') ? 'to Nino' : 'to another'}`)
  await open(NINO)
  await run(`(async () => { const { settings } = await window.harness.getState(); settings.app.launchAtLogin = true; settings.appearance.character = 'ali'; await window.harness.settings.set(settings) })()`)
  await until('Ali’s icon again', () => icon(NINO))
  const login = () => sh('sudo', '-n', 'sfltool', 'dumpbtm').stdout.split(/\n(?= #\d+:)/).filter((x) => /nino/i.test(x)).join('\n').slice(0, 1500)
  console.log(`    open at login, before: ${login()}`)
  await quit(NINO)
  console.log(`    open at login, after: ${login()}`)
  await open(ALI)
  console.log(`    the app then says: ${await run(`window.harness.getState().then((s) => s.settings.app.launchAtLogin)`)}`)
  await quit(ALI)
  await tiles('5-end')
}

async function windows() {
  const ps = (code) => execFileSync('powershell.exe', ['-NoProfile', '-Command', code], { encoding: 'utf8' }).trim()
  const start = ps(`[Environment]::GetFolderPath('Programs')`)
  const desktop = ps(`[Environment]::GetFolderPath('Desktop')`)
  const link = (file) => (fs.existsSync(file) ? JSON.parse(ps(`$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${file}'); ConvertTo-Json @{ target = $s.TargetPath; icon = $s.IconLocation }`)) : null)
  const links = (name) => [start, desktop].map((d) => link(path.join(d, `${name}.lnk`)))
  const setup = path.join(release, fs.readdirSync(release).find((f) => /win.*\.exe$/.test(f)))
  const install = () => execFileSync(setup, ['/S', '/currentuser'], { timeout: 240_000 })
  install()
  const [first] = await until('the Start menu shortcut', () => links('Nino')[0] && links('Nino'))
  const exe = first.target
  console.log(`    installed: ${exe}, icon ${first.icon}`)
  const open = async () => (spawn(exe, [`--remote-debugging-port=${PORT}`], { env: env(), stdio: 'ignore', detached: true }).unref(), opened())
  const quit = async () => {
    // Closing the window leaves the app in the tray, so end it as the system would.
    spawnSync('taskkill', ['/IM', path.basename(exe), '/F', '/T'])
    await closed()
    await sleep(1500)
  }
  await open()
  await pick('ali')
  await until('Ali’s shortcuts', () => links('Ali').every((l) => l && /ali\.ico/i.test(l.icon)))
  await quit()
  check('the Start menu and the desktop show Ali after the app ends', links('Ali').every((l) => l.target === exe) && links('Nino').every((l) => !l), JSON.stringify([links('Ali'), links('Nino')]))
  const ico = links('Ali')[0].icon.replace(/,\d+$/, '')
  ps(`Add-Type -AssemblyName System.Drawing; $i = [System.Drawing.Icon]::new('${ico}', 128, 128); $i.ToBitmap().Save('${path.join(shots, 'win32-installed-ali-icon.png')}')`)
  ps(`Add-Type -AssemblyName System.Drawing; [System.Drawing.Icon]::ExtractAssociatedIcon('${path.join(start, 'Ali.lnk')}').ToBitmap().Save('${path.join(shots, 'win32-installed-ali-shortcut.png')}')`)
  check('Windows reads the icon', ['icon', 'shortcut'].every((x) => fs.statSync(path.join(shots, `win32-installed-ali-${x}.png`)).size > 300))
  if (process.env.PICTURES_IN_LOG) for (const x of ['icon', 'shortcut']) console.log(`PIC ${x} ${fs.readFileSync(path.join(shots, `win32-installed-ali-${x}.png`)).toString('base64')}`)
  // An update runs the installer again.
  install()
  check('the installer brings Nino’s name back, with no second shortcut', links('Nino').every(Boolean) && links('Ali').every((l) => !l), JSON.stringify([links('Ali'), links('Nino')]))
  await open()
  await until('Ali’s shortcuts again', () => links('Ali').every((l) => l && /ali\.ico/i.test(l.icon)) && links('Nino').every((l) => !l))
  console.log('ok  and the updated app puts Ali’s back')
  await pick('nino')
  await until('Nino’s shortcuts', () => links('Nino').every((l) => l && !/ali\.ico/i.test(l.icon)) && links('Ali').every((l) => !l))
  console.log('ok  back to Nino')
  await pick('ali')
  await until('Ali’s shortcuts', () => links('Ali').every(Boolean))
  await quit()
  execFileSync(path.join(path.dirname(exe), 'Uninstall Nino.exe'), ['/S', '/currentuser'], { timeout: 120_000 })
  await until('the shortcuts to go with the app', () => [...links('Ali'), ...links('Nino')].every((l) => !l))
  console.log('ok  uninstalling takes Ali’s shortcuts along')
}

async function linux() {
  const own = path.join(work, 'share')
  process.env.XDG_DATA_HOME = own
  const file = path.join(own, 'applications/nino.desktop')
  const installed = '/usr/share/applications/nino.desktop'
  // What the Arch package puts there.
  const entry = path.join(work, 'nino.desktop')
  fs.writeFileSync(entry, '[Desktop Entry]\nName=Nino\nExec=/usr/bin/nino %U\nTerminal=false\nType=Application\nIcon=nino\nStartupWMClass=Nino\nCategories=Development;\n')
  const root = process.getuid() === 0 ? [] : ['sudo', '-n']
  const as = (...a) => execFileSync([...root, ...a][0], [...root, ...a].slice(1))
  as('install', '-Dm644', entry, installed)
  try {
    const child = spawn(path.join(release, 'linux-unpacked/nino'), [`--remote-debugging-port=${PORT}`, '--no-sandbox'], { env: env(), stdio: 'ignore' })
    await opened()
    await pick('ali')
    await until('Ali’s launcher', () => fs.existsSync(file) && /^Name=Ali$/m.test(fs.readFileSync(file, 'utf8')))
    const icon = /^Icon=(.*)$/m.exec(fs.readFileSync(file, 'utf8'))[1]
    check('the launcher shows Ali', fs.statSync(icon).size > 1000)
    await pick('nino')
    await until('Nino’s launcher', () => !fs.existsSync(file))
    console.log('ok  back to Nino')
    child.kill()
    await closed()
  } finally {
    as('rm', '-f', installed)
  }
}

fs.mkdirSync(shots, { recursive: true })
fs.mkdirSync(data)
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ app: { onboarded: true, layoutChosen: true }, appearance: { language: 'en' } }))
;({ darwin: mac, win32: windows, linux })[process.platform]().then(
  () => process.exit(0),
  (e) => {
    console.error(`FAILED  ${e.message}\n${logs().split('\n').filter((l) => /"look"|"level":"(warn|error)"/.test(l)).join('\n').slice(-3000)}`)
    process.exit(1)
  },
)
