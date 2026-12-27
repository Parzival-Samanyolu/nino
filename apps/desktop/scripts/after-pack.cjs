// electron-builder afterPack hook (runs before signing). node-pty's `spawn-helper` (macOS/Linux)
// is published without the execute bit, and without it every terminal fails with
// "posix_spawnp failed". Set it on the unpacked copy inside the app.
// The Mac app also gets the small plug-in that draws its icon in the Dock while it's closed.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

function walk(dir, found) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, found)
    else if (e.name === 'spawn-helper') found.push(p)
  }
  return found
}

/** Compiles native/dock-tile for both kinds of Mac. The app's Info.plist names it (NSDockTilePlugIn). */
function addDockTile(app) {
  const from = path.join(__dirname, '..', 'native', 'dock-tile')
  const contents = path.join(app, 'Contents', 'PlugIns', 'NinoTile.docktileplugin', 'Contents')
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true })
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true })
  fs.copyFileSync(path.join(from, 'Info.plist'), path.join(contents, 'Info.plist'))
  for (const icon of ['nino.png', 'ali.png']) fs.copyFileSync(path.join(__dirname, '..', 'src', 'main', 'icons', icon), path.join(contents, 'Resources', icon))
  execFileSync('/usr/bin/xcrun', ['clang', '-bundle', '-fobjc-arc', '-Os', '-Wall', '-Werror', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=12.0', '-framework', 'Cocoa', '-o', path.join(contents, 'MacOS', 'NinoTile'), path.join(from, 'NinoTile.m')], { stdio: 'inherit' })
  // electron-builder signs what it knows inside the app, and not this. A release signs it again (self-sign.cjs).
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', path.join(contents, '..')], { stdio: 'inherit' })
  console.log('  • added the Dock icon plug-in')
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === 'win32') return
  const resources =
    context.electronPlatformName === 'darwin'
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(context.appOutDir, 'resources')
  const pty = path.join(resources, 'app.asar.unpacked', 'node_modules', 'node-pty')
  if (!fs.existsSync(pty)) throw new Error(`node-pty is missing from the packaged app (${pty})`)
  for (const helper of walk(pty, [])) {
    fs.chmodSync(helper, 0o755)
    console.log(`  • made ${path.relative(resources, helper)} executable`)
  }
  // The two halves of the universal app are packed first, in folders of their own.
  if (context.electronPlatformName === 'darwin' && !context.appOutDir.endsWith('-temp')) addDockTile(path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`))
}
