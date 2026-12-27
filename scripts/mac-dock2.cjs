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
  const A = '/Applications/Nino.app', B = '/Applications/Ali.app', ID = 'io.github.parzival-samanyolu.nino'
  const dock = (...l) => sh(`osascript -e 'tell application "System Events" to tell process "Dock"' ${l.map((x) => `-e '${x}'`).join(' ')} -e 'end tell'`, true).out
  const near = async (tag) => { await sleep(1500); const at = dock('get {position, size} of (first UI element of list 1 whose name is "Nino" or name is "Ali")').split(',').map((x) => Math.round(+x)); if (at.length < 4 || at.some(isNaN)) return console.log(tag, 'no tile', at.join()); sh(`screencapture -x -R${at[0]},${at[1]},${at[2]},${at[3]} /tmp/${tag}.png`, true); console.log(`IMG ${tag} ${fs.readFileSync(`/tmp/${tag}.png`).toString('base64')}`) }
  const keep = () => dock('perform action "AXShowMenu" of UI element "Nino" of list 1', 'delay 1', 'click menu item "Options" of menu 1 of UI element "Nino" of list 1', 'delay 1', 'click menu item "Keep in Dock" of menu 1 of menu item "Options" of menu 1 of UI element "Nino" of list 1')
  const LS = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'
  const nino = (d) => { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(`${d}/settings.json`, JSON.stringify({ app: { onboarded: true }, appearance: { character: 'nino' } })) }
  const press = async (why) => { sh(`pkill -9 -f Contents/MacOS/Nino`, true); await sleep(1500); const r = dock('perform action "AXPress" of (first UI element of list 1 whose name is "Nino" or name is "Ali")'); await sleep(9000); console.log(`PRESS ${why}: ${sh("pgrep -fl 'Contents/MacOS/Nino$'", true).out || 'NOTHING'} (${r.slice(0, 90)})`); sh(`osascript -e 'tell application "System Events" to keystroke return'`, true); sh(`pkill -9 -f Contents/MacOS/Nino`, true); await sleep(2000) }
  const tell = (who) => sh(`defaults write ${ID} Character ${who}; osascript -l JavaScript -e 'ObjC.import("Foundation"); $.NSDistributedNotificationCenter.defaultCenter.postNotificationNameObjectUserInfoDeliverImmediately("${ID}.look", $(), $(), true); "sent"'`, true)
  const plugIn = (app) => { const P = `${app}/Contents/PlugIns/NinoTile.docktileplugin/Contents`
    sh(`mkdir -p '${P}/MacOS' '${P}/Resources' && clang -fobjc-arc -bundle -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -framework Cocoa -o '${P}/MacOS/NinoTile' ${REPO}/dock/NinoTile.m && cp ${ALI} '${P}/Resources/ali.png' && cp ${REPO}/dock/Info.plist '${P}/Info.plist'; /usr/libexec/PlistBuddy -c 'Add :NSDockTilePlugIn string NinoTile.docktileplugin' '${app}/Contents/Info.plist'; codesign --force --sign - '${app}/Contents/PlugIns/NinoTile.docktileplugin'; codesign --force --sign - '${app}'; codesign --verify --deep --strict '${app}' && echo signed`) }
  const N = '/tmp/next/Nino.app'
  sh('mkdir -p /tmp/next /tmp/bin')
  const run = () => sh("pgrep -fl 'Contents/MacOS/Nino$'", true).out || 'NOTHING'
  const look = async (why, pic) => {
    const r = dock('perform action "AXPress" of (first UI element of list 1 whose name is "Nino" or name is "Ali")')
    await sleep(3000); const a = run(); await sleep(6000); const b = run(); await sleep(6000)
    console.log(`PRESS ${why}: 3s ${a} | 9s ${b} | 15s ${run()} (${r.slice(0, 90)})`)
    if (/NOTHING/.test(b)) { await shot(pic); console.log('LOG ' + sh(`sudo -n log show --last 25s --style compact --predicate 'process == "Dock" OR process == "CoreServicesUIAgent" OR process == "syspolicyd" OR process == "lsd"' | grep -iE 'nino|ali\\.app|launch|error|denied|bookmark' | cut -c1-330 | tail -25`, true).out) }
    sh('pkill -9 -f Contents/MacOS/Nino', true); await sleep(2500)
  }
  sh('mkdir -p /tmp/next /tmp/bin')
  let made = false
  const tileData = () => sh(`defaults export com.apple.dock - | plutil -extract persistent-apps json -o - - 2>/dev/null || defaults read com.apple.dock persistent-apps | grep -iE -A14 'nino|ali\\.app' | grep -E 'CFURLString|file-label|mod-date|bundle-id|dock-extra' | head`, true).out.slice(0, 900)
  const fresh = async () => {
    sh(`pkill -9 -f Contents/MacOS/Nino; rm -rf '${A}' '${B}'`, true)
    sh('defaults delete com.apple.dock persistent-apps; killall Dock; sleep 5', true)
    install('0.0.5-alpha'); if (!made) { sh(`ditto '${A}' '${N}'`); plugIn(N); made = true }
    nino('/tmp/n1'); await launch(A, '/tmp/n1', 9371); await sleep(3000); keep(); await sleep(1000); await quit(); await sleep(1500)
    console.log('TILE kept ' + tileData())
    sh(`rm -rf '${A}' && ditto '${N}' '${A}'`)
    await launch(A, '/tmp/n1', 9371); await sleep(3000); await quit(); await sleep(1500)
  }
  const link = (hide = true) => sh(`mv '${A}' '${B}' && ln -s Ali.app '${A}' ${hide ? `&& chflags -h hidden '${A}'` : ''}`)
  await step('T1 renamed with a hidden link', async () => { await fresh(); link(); await look('V1', 'v1'); console.log('TILE ' + tileData()); await launch(B, '/tmp/n1', 9371); await sleep(3000); await quit(); await look('V1 after opening Ali by name', 'v1b'); sh('killall Dock; sleep 6', true); await look('V1 after the Dock restarted', 'v1c') })
  await step('T2 without a link', async () => { await fresh(); sh(`mv '${A}' '${B}'`); await look('V2', 'v2') })
  await step('T3 a link that shows', async () => { await fresh(); link(false); await look('V3', 'v3') })
  await step('T4 link, registered', async () => { await fresh(); link(); sh(`${LS} -f '${B}'; ${LS} -f '${A}'`, true); await look('V4', 'v4') })
  await step('T5 not renamed', async () => { await fresh(); await look('V5', 'v5'); link(); await look('V5 then renamed', 'v5b') })
  process.exit(0)
})()
