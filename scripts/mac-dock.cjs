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
  await step('a kept tile, Nino, then Ali’s icon on the file', async () => {
    install('0.0.5-alpha'); nino('/tmp/n1'); await launch(A, '/tmp/n1', 9371); await sleep(3000); keep(); await quit(); await near('a0-kept')
    set(A, ALI); await near('a1-set'); await sleep(5000); await near('a2-later')
    sh(`touch '${A}'`, true); await near('a3-touch'); sh(`${LS} -f '${A}'`, true); await near('a4-lsregister')
    sh('killall Dock; sleep 5', true); await near('a5-dock')
    if (true) { sh(`touch '${A}'; killall Dock; sleep 5`, true); await near('a6-touch-dock') }
    sh('killall -KILL iconservicesagent iconservicesd Dock; sudo -n killall -KILL iconservicesd; sleep 6', true); await near('a7-iconservices')
  })
  await step('and back to Nino', async () => {
    set(A); await near('b1-removed'); sh(`touch '${A}'; ${LS} -f '${A}'`, true); await near('b2-touch'); sh('killall Dock; sleep 5', true); await near('b3-dock')
    sh('killall -KILL iconservicesagent Dock; sleep 6', true); await near('b4-iconservices')
  })
  await step('renamed with the icon', async () => {
    set(A, ALI); sh(`mv '${A}' '${B}'`); await near('c1-renamed'); sh('killall Dock; sleep 5', true); await near('c2-dock'); sh(`mv '${B}' '${A}'`); set(A); sh('killall Dock; sleep 5', true); await near('c3-back')
  })
  await step('Apple’s way: a Dock tile plug-in in the app', async () => {
    dock('perform action "AXShowMenu" of UI element "Nino" of list 1', 'delay 1', 'click menu item "Options" of menu 1 of UI element "Nino" of list 1', 'delay 1', 'click menu item "Remove from Dock" of menu 1 of menu item "Options" of menu 1 of UI element "Nino" of list 1')
    const P = `${A}/Contents/PlugIns/NinoTile.docktileplugin/Contents`
    sh(`mkdir -p '${P}/MacOS' '${P}/Resources' && clang -fobjc-arc -bundle -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -framework Cocoa -o '${P}/MacOS/NinoTile' ${REPO}/dock/NinoTile.m && cp ${ALI} '${P}/Resources/ali.png'`)
    fs.writeFileSync(`${P}/Info.plist`, `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${ID}.tile</string><key>CFBundleName</key><string>NinoTile</string><key>CFBundleExecutable</key><string>NinoTile</string><key>CFBundlePackageType</key><string>BNDL</string><key>CFBundleVersion</key><string>1</string><key>NSPrincipalClass</key><string>NinoTile</string></dict></plist>`)
    sh(`/usr/libexec/PlistBuddy -c 'Add :NSDockTilePlugIn string NinoTile.docktileplugin' '${A}/Contents/Info.plist'; codesign --force --sign - '${A}/Contents/PlugIns/NinoTile.docktileplugin'; codesign --force --sign - '${A}'; codesign --verify --deep --strict '${A}' && echo signed; ${LS} -f '${A}'`)
    sh(`defaults delete ${ID} Character`, true); await launch(A, '/tmp/n1', 9371); await sleep(3000); keep(); await quit(); await near('p0-kept')
    sh(`defaults write ${ID} Character ali; osascript -l JavaScript -e 'ObjC.import("Foundation"); $.NSDistributedNotificationCenter.defaultCenter.postNotificationNameObjectUserInfoDeliverImmediately("${ID}.look", $(), $(), true); "sent"'`); await near('p1-told')
    sh('killall Dock; sleep 6', true); await near('p2-dock-restarted')
    await launch(A, '/tmp/n1', 9371); await sleep(3000); await near('p3-running'); await quit(); await near('p4-quit')
    sh(`defaults write ${ID} Character nino; osascript -l JavaScript -e 'ObjC.import("Foundation"); $.NSDistributedNotificationCenter.defaultCenter.postNotificationNameObjectUserInfoDeliverImmediately("${ID}.look", $(), $(), true); "sent"'`); await near('p5-back')
    sh(`log show --last 4m --style compact --predicate 'eventMessage CONTAINS "NinoTile" OR eventMessage CONTAINS "docktileplugin"' 2>/dev/null | cut -c1-260 | tail -25`)
  })
  process.exit(0)
})()
