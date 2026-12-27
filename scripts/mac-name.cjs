// On a Mac: what of the installed app's icon and name can follow the character without breaking its signature. Publishes nothing.
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sh = (c, quiet) => { const r = spawnSync('/bin/bash', ['-c', c], { encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 }); const out = (r.stdout + r.stderr).trim(); if (!quiet) console.log(`$ ${c.slice(0, 230)}\n${out.slice(0, 1800)}\n  -> ${r.status}`); return { out, code: r.status } }
const REPO = process.cwd(), ALI = `${REPO}/apps/desktop/src/main/icons/ali.png`, NINO = `${REPO}/apps/desktop/src/main/icons/nino.png`
fs.writeFileSync('/tmp/seticon.js', `ObjC.import('AppKit'); function run(a){ const img = a[1] ? $.NSImage.alloc.initWithContentsOfFile(a[1]) : $(); return String($.NSWorkspace.sharedWorkspace.setIconForFileOptions(img, a[0], 0)) }`)
fs.writeFileSync('/tmp/geticon.js', `ObjC.import('AppKit'); function run(a){ const i = $.NSWorkspace.sharedWorkspace.iconForFile(a[0]); const n = 128, r = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, n, n, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0); $.NSGraphicsContext.saveGraphicsState; $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(r)); i.drawInRect($.NSMakeRect(0,0,n,n)); r.representationUsingTypeProperties(4, $()).writeToFileAtomically(a[1], true); return $.NSFileManager.defaultManager.displayNameAtPath(a[0]).js }`)
const set = (app, img) => sh(`osascript -l JavaScript /tmp/seticon.js '${app}' ${img ? `'${img}'` : ''}`)
const icon = (app, tag) => { const r = sh(`osascript -l JavaScript /tmp/geticon.js '${app}' /tmp/${tag}.png`); if (fs.existsSync(`/tmp/${tag}.png`)) console.log(`IMG ${tag} ${fs.readFileSync(`/tmp/${tag}.png`).toString('base64')}`); return r }
const REQ = `identifier "io.github.parzival-samanyolu.nino" and certificate root = H"45c78e045494266845104574b1c4cf1d3474dfdf"`
const sign = (app) => { sh(`codesign --verify --deep --strict --verbose=2 '${app}'`); sh(`codesign --verify --verbose=2 '${app}'`); sh(`codesign --verify --deep -R='${REQ}' '${app}' && echo same identity`); sh(`ls -la@ '${app}' | head -12`) }
const install = (v, to = '/Applications/Nino.app') => { sh(`[ -f /tmp/${v}.dmg ] || curl -fsSL -o /tmp/${v}.dmg https://github.com/Parzival-Samanyolu/nino/releases/download/v${v}/Nino-${v}-mac-universal.dmg; hdiutil attach -nobrowse -mountpoint /tmp/dmg-${v} /tmp/${v}.dmg >/dev/null; ditto /tmp/dmg-${v}/Nino.app '${to}'; hdiutil detach /tmp/dmg-${v} >/dev/null; ls /Applications | grep -E 'Nino|Ali'`) }
const shot = async (tag, x = 0, y = 0, w = 0, h = 0) => { sh(`screencapture -x ${w ? `-R${x},${y},${w},${h}` : ''} /tmp/${tag}.png && sips -Z 1100 -s format jpeg -s formatOptions 55 /tmp/${tag}.png --out /tmp/${tag}.jpg >/dev/null`, true); if (fs.existsSync(`/tmp/${tag}.jpg`)) console.log(`JPG ${tag} ${fs.readFileSync(`/tmp/${tag}.jpg`).toString('base64')}`) }
const version = (app) => sh(`/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' '${app}/Contents/Info.plist'`, true).out
const evalIn = async (port, expression) => { const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && !/quick|panel/.test(t.url)); const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r)); return new Promise((r) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) (ws.close(), r(d.result?.result?.value ?? JSON.stringify(d.result).slice(0, 400))) }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })) }) }
const until = async (what, fn, ms) => { for (const end = Date.now() + ms; !(await fn()); await sleep(1000)) if (Date.now() > end) { console.log(`TOO LONG: ${what}`); return false } return true }
const launch = async (app, data, port) => { fs.mkdirSync(data, { recursive: true }); fs.mkdirSync('/tmp/ws', { recursive: true }); if (!fs.existsSync(`${data}/settings.json`)) fs.writeFileSync(`${data}/settings.json`, JSON.stringify({ app: { onboarded: true, lastWorkspace: '/tmp/ws', openWorkspaces: ['/tmp/ws'] }, appearance: { character: 'ali' } })); sh(`open -n --env HARNESS_DATA_DIR=${data} --env XB_TELEMETRY=0 -a '${app}' --args --remote-debugging-port=${port}`); return until(`${app} to open`, async () => { try { return (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).some((t) => t.type === 'page') } catch { return false } }, 40000) }
const quit = async () => { sh(`osascript -e 'tell application id "io.github.parzival-samanyolu.nino" to quit' & sleep 4; pkill -f 'Contents/MacOS/Nino' ; sleep 2; pkill -9 -f 'Contents/MacOS/Nino' ; sleep 1; pgrep -fl MacOS/Nino`, true); await sleep(1500) }
const step = async (name, fn) => { console.log(`\n===== ${name}`); try { await fn() } catch (e) { console.log('THREW', e.message) } }
;(async () => {
  sh('sw_vers; csrutil status; uname -m')
  const A = '/Applications/Nino.app', B = '/Applications/Ali.app'
  const ID = 'io.github.parzival-samanyolu.nino'
  const asn = `$(lsappinfo find bundleid=${ID} | head -1)`
  // The Dock as the person sees it: its tiles by name, through accessibility.
  const tiles = () => sh(`osascript -e 'tell application "System Events" to tell process "Dock" to get name of every UI element of list 1'`)
  const update = async (name, at, icon0) => step(name, async () => {
    sh(`rm -rf /tmp/upd-${icon0}; rm -rf ~/Library/Caches/${ID}.ShipIt; ls /Applications | grep -E 'Nino|Ali'`)
    install('0.0.4-alpha', at); if (icon0 === 'icon') set(at, ALI)
    const data = `/tmp/d-${icon0}-${at === B ? 'b' : 'a'}`
    await launch(at, data, 9372)
    const log = () => (fs.existsSync(`${data}/logs`) ? fs.readdirSync(`${data}/logs`).map((f) => fs.readFileSync(`${data}/logs/${f}`, 'utf8')).join('') : '')
    await until('the download', () => /Update downloaded|"level":"error"/.test(log()), 240000); await sleep(3000)
    console.log(await evalIn(9372, 'window.harness.app.installUpdate()').catch((e) => e.message))
    console.log('updated in place', await until('0.0.5 in place', () => version(at) === '0.0.5-alpha', 90000)); await sleep(8000)
    sh(`ls /Applications | grep -E 'Nino|Ali'; pgrep -fl MacOS/Nino | cut -c1-120; ls -a '${at}'; tail -30 ~/Library/Caches/${ID}.ShipIt/ShipIt_stderr.log`); sign(at); icon(at, `u-${icon0}-${at === B ? 'ali' : 'nino'}`)
    await quit()
    sh(`mkdir -p /tmp/gone && mv '${at}' /tmp/gone/$RANDOM.app`)
  })
  await update('0.0.4 as Ali.app with Ali’s icon updates itself', B, 'icon')
  await update('0.0.4 as Ali.app, its own icon', B, 'plain')
  await update('0.0.4 as Nino.app with Ali’s icon', A, 'icon')
  await step('the running name', async () => {
    install('0.0.5-alpha'); await launch(A, '/tmp/d1', 9371); await sleep(4000); tiles()
    sh(`lsappinfo setinfo ${asn} LSDisplayName=Ali; lsappinfo info ${asn} | head -12`); sh(`lsappinfo setinfo ${asn} --name Ali; lsappinfo info -only name ${asn}`); await sleep(2000); tiles(); await shot('n1-setinfo')
    sh(`osascript -e 'tell application "System Events" to get name of every menu bar item of menu bar 1 of process "Nino"'`)
  })
  await step('kept in the Dock by its own menu, then renamed after quitting', async () => {
    sh(`osascript -e 'tell application "System Events" to tell process "Dock"' -e 'perform action "AXShowMenu" of UI element "Nino" of list 1' -e 'delay 1' -e 'click menu item "Options" of menu 1 of UI element "Nino" of list 1' -e 'delay 1' -e 'click menu item "Keep in Dock" of menu 1 of menu item "Options" of menu 1 of UI element "Nino" of list 1' -e 'end tell'`); await sleep(2000)
    sh(`defaults read com.apple.dock persistent-apps | grep -E 'CFURLString"|file-label|bundle-id' | tail -4`)
    await quit(); set(A, ALI); tiles(); await shot('k1-before')
    sh(`mv '${A}' '${B}'`); await sleep(6000); tiles(); sh(`defaults read com.apple.dock persistent-apps | grep -E 'CFURLString"|file-label' | tail -2`); await shot('k2-renamed')
    sh(`osascript -e 'tell application "System Events" to tell process "Dock" to perform action "AXPress" of (last UI element of list 1 whose name is "Nino" or name is "Ali")'`); await sleep(9000); sh('pgrep -fl MacOS/Nino | cut -c1-120'); tiles(); await shot('k3-pressed')
    sh(`defaults read com.apple.dock persistent-apps | grep -E 'CFURLString"|file-label' | tail -2`); await quit(); await sleep(2000); tiles(); await shot('k4-quit')
    sh('killall Dock; sleep 6'); tiles(); await shot('k5-dock-restarted')
    sh(`mv '${B}' '${A}'`); set(A); sh('sleep 5; killall Dock; sleep 6'); tiles(); await shot('k6-back')
    sh(`osascript -e 'tell application "System Events" to tell process "Dock" to perform action "AXPress" of (last UI element of list 1 whose name is "Nino" or name is "Ali")'`); await sleep(8000); sh('pgrep -fl MacOS/Nino | cut -c1-120'); await quit()
  })
  await step('opened by its id after a rename', async () => { sh(`mv '${A}' '${B}'; open -b ${ID}; sleep 7; pgrep -fl MacOS/Nino | cut -c1-120`); await quit() })
  await step('macOS’s own rules on changing apps', async () => { sh(`log show --last 15m --style compact --predicate 'eventMessage CONTAINS "kTCCServiceSystemPolicyAppBundles"' 2>/dev/null | cut -c1-260 | tail -12`) })
  process.exit(0)
})()
