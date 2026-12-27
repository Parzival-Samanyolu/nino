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
const quit = async () => { sh(`osascript -e 'tell application id "io.github.parzival-samanyolu.nino" to quit' & sleep 4; pkill -f MacOS/Nino$ ; sleep 1; pgrep -fl MacOS/Nino`, true); await sleep(1500) }
const step = async (name, fn) => { console.log(`\n===== ${name}`); try { await fn() } catch (e) { console.log('THREW', e.message) } }
;(async () => {
  sh('sw_vers; csrutil status; uname -m')
  const A = '/Applications/Nino.app', B = '/Applications/Ali.app'
  await step('as published', async () => { install('0.0.5-alpha'); sign(A); icon(A, 'icon-0-published') })
  await step('icon set from outside', async () => { set(A, ALI); sign(A); icon(A, 'icon-1-ali') })
  await step('it still opens; the Dock while running and after quitting', async () => {
    console.log('opened', await launch(A, '/tmp/d1', 9371)); await sleep(5000); sh(`lsappinfo info -only name,bundlepath,bundleid $(lsappinfo find bundleid=io.github.parzival-samanyolu.nino | head -1)`); await shot('s1-running'); await quit()
  })
  await step('icon taken off again', async () => { set(A); sign(A); icon(A, 'icon-2-back') })
  await step('icon set by the app itself (its own terminal, so macOS sees Nino do it)', async () => {
    await launch(A, '/tmp/d1', 9371); await sleep(3000)
    console.log('api', await evalIn(9371, `Object.keys(window.harness).join() + ' | ' + Object.keys(window.harness.term || {}).join()`))
    console.log('term', await evalIn(9371, `(async () => { const s = await window.harness.getState(); const cwd = s.workspace || s.session.meta.cwd; try { const id = await window.harness.term.open('/tmp/ws', 80, 24); await new Promise(r => setTimeout(r, 1500)); await window.harness.term.write(id, "osascript -l JavaScript /tmp/seticon.js '${A}' '${ALI}' > /tmp/bynino.txt 2>&1\\r"); return 'ok ' + id } catch (e) { return String(e) } })()`))
    await sleep(8000); sh('cat /tmp/bynino.txt'); icon(A, 'icon-3-by-app'); sign(A)
    sh(`log show --last 1m --style compact --predicate 'subsystem == "com.apple.TCC" AND eventMessage CONTAINS "AppManagement"' 2>/dev/null | tail -8`); await quit()
  })
  await step('renamed to Ali.app while closed', async () => { sh(`mv '${A}' '${B}'`); sign(B); icon(B, 'icon-4-renamed'); sh(`mdls -name kMDItemDisplayName -name kMDItemCFBundleIdentifier '${B}'`)
    console.log('opened', await launch(B, '/tmp/d1', 9371)); await sleep(5000); sh(`lsappinfo info -only name,bundlepath $(lsappinfo find bundleid=io.github.parzival-samanyolu.nino | head -1)`)
    sh(`osascript -e 'tell application "System Events" to get name of every process whose background only is false'`); await shot('s2-renamed'); console.log('version', version(B)); await quit() })
  await step('renamed while it runs', async () => { await launch(B, '/tmp/d1', 9371); await sleep(4000); sh(`mv '${B}' '${A}'`); await sleep(1000); console.log('alive', await evalIn(9371, `window.harness.getState().then((s) => s.version)`)); console.log('reload', await evalIn(9371, `(location.reload(), 'sent')`)); await sleep(4000); console.log('after a reload', await evalIn(9371, `window.harness.getState().then((s) => s.version)`).catch((e) => e.message)); await quit() })
  await step('the older version as Ali.app with Ali’s icon updates itself', async () => {
    sh(`mkdir -p /tmp/old && mv /Applications/Nino.app /tmp/old/ ; ls /Applications | grep -E 'Nino|Ali'`); install('0.0.4-alpha', B); set(B, ALI); sign(B)
    await launch(B, '/tmp/d2', 9372)
    const log = () => (fs.existsSync('/tmp/d2/logs') ? fs.readdirSync('/tmp/d2/logs').map((f) => fs.readFileSync(`/tmp/d2/logs/${f}`, 'utf8')).join('') : '')
    await until('the download', () => /Update downloaded|"level":"error"/.test(log()), 240000); await sleep(3000)
    console.log(await evalIn(9372, 'window.harness.app.installUpdate()').catch((e) => e.message))
    await until('0.0.5 in place', () => version(B) === '0.0.5-alpha' || version(A) === '0.0.5-alpha', 120000); await sleep(12000)
    sh(`ls /Applications | grep -E 'Nino|Ali'`); console.log('Ali.app', version(B), '| Nino.app', version(A)); sh('pgrep -fl MacOS/Nino'); sign(fs.existsSync(B) ? B : A); icon(fs.existsSync(B) ? B : A, 'icon-5-updated')
    console.log(log().split('\n').filter((l) => /updater/.test(l)).map((l) => l.slice(0, 240)).join('\n')); await quit()
  })
  await step('kept in the Dock, then renamed', async () => {
    const at = fs.existsSync(B) ? B : A; const other = at === B ? A : B
    sh(`defaults write com.apple.dock persistent-apps -array "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://${at}/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"; killall Dock; sleep 6`); set(at, ALI); await sleep(1500); await shot('s3-dock-before')
    sh(`mv '${at}' '${other}'; sleep 5; defaults read com.apple.dock persistent-apps | grep -E 'CFURLString"|file-label'`); await shot('s4-dock-after-rename'); sh('killall Dock; sleep 6; defaults read com.apple.dock persistent-apps | grep -E \'CFURLString"|file-label\''); await shot('s5-dock-restarted')
  })
  process.exit(0)
})()
