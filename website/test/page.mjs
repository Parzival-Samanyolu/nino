// The parts of the page that change by themselves: the newest version, the drifting pictures, the app's themes, day and night, one clock.
import { createRequire } from 'node:module'
import path from 'node:path'
const { chromium } = createRequire(process.env.PLAYWRIGHT || import.meta.url)('playwright')
const url = 'file://' + path.resolve(path.dirname(new URL(import.meta.url).pathname), '../dist/index.html')
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--headless=shell'] })
const at = 'https://github.com/Parzival-Samanyolu/nino/releases/download/'
const rel = (v, ends, draft = false) => ({ tag_name: v, draft, assets: ends.map((e) => ({ name: 'Nino-x' + e, size: 99e6, browser_download_url: `${at}${v}/Nino-x${e}` })) })
const three = ['.dmg', '.zip', '.exe', '.AppImage']
let fail = 0
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(got) + ' instead of ' + JSON.stringify(want)) }
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Safari/605'
const visit = async (releases, opts = {}) => {
  const c = await b.newContext({ viewport: { width: 1200, height: 800 }, userAgent: mac, locale: 'en', ...opts }), p = await c.newPage()
  p.on('pageerror', (e) => { fail++; console.log('ERROR', e.message) })
  await p.route('https://api.github.com/**', (r) => (releases ? r.fulfill({ json: releases, headers: { 'access-control-allow-origin': '*' } }) : r.abort()))
  await p.goto(url); await p.waitForTimeout(500)
  return p
}
const top = (p) => p.evaluate(() => [document.querySelector('#dl').href, document.querySelector('.hello [data-t=alpha]').textContent])
await Promise.all([
  (async () => is('newest version', await top(await visit([rel('v0.1.0-alpha', ['.dmg']), rel('v0.2.0-alpha', three, true), rel('v0.0.9-alpha', three), rel('v0.0.8-alpha', three)])), [at + 'v0.0.9-alpha/Nino-x.dmg', 'Alpha 0.0.9']))(),
  (async () => is('GitHub out of reach', await top(await visit(null)), [at + 'v0.0.8-alpha/Nino-0.0.8-alpha-mac-universal.dmg', 'Alpha 0.0.8']))(),
  (async () => is('a link from somewhere else is ignored', await top(await visit([{ tag_name: 'v9.9.9', assets: three.map((e) => ({ name: 'x' + e, size: 1, browser_download_url: 'https://example.com/x' + e })) }])), [at + 'v0.0.8-alpha/Nino-0.0.8-alpha-mac-universal.dmg', 'Alpha 0.0.8']))(),
  (async () => {
    const p = await visit(null)
    await p.evaluate(() => document.querySelector('#strip').scrollIntoView({ block: 'center', behavior: 'instant' }))
    await p.waitForTimeout(2500)
    const x = () => p.evaluate(() => Math.round(document.querySelector('.track').getBoundingClientRect().x))
    const before = await x(); is('pictures drift', before < -30, true)
    await p.evaluate(() => document.querySelector('#strip').dispatchEvent(new Event('touchstart')))
    is('no jump when you take them', Math.abs((await x()) - before) < 4, true)
    await p.waitForTimeout(400); is('and they stay', Math.abs((await x()) - before) < 4, true)
    // Between faces the clock rests.
    is('clock rests', await p.evaluate(async () => { scrollTo({ top: document.querySelector('.models').offsetTop, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 500)); let n = 0; const raf = requestAnimationFrame; window.requestAnimationFrame = (f) => (n++, raf(f)); await new Promise((r) => setTimeout(r, 500)); return n }), 0)
    await p.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await p.waitForTimeout(400)
    const pic = () => p.evaluate(() => document.querySelector('#heroface').toDataURL())
    const one = await pic(); await p.waitForTimeout(200); is('and starts again', one !== await pic(), true)
  })(),
  (async () => {
    const p = await visit(null, { colorScheme: 'light' }), worn = () => p.evaluate(() => [...document.querySelectorAll('#wear .on img')].map((i) => [i.currentSrc.split('/').pop(), i.naturalWidth > 0]))
    await p.evaluate(() => document.querySelector('#wear').scrollIntoView({ block: 'center', behavior: 'instant' })); await p.waitForTimeout(900)
    is('Azerbaijan by day', await worn(), [['azerbaijan.webp', true]])
    await p.waitForTimeout(4400); is('then the next one', await worn(), [['carpet.webp', true]])
    for (let i = 0; i < 9; i++) { await p.click('#th' + i); await p.waitForTimeout(350); is('theme ' + (i + 1), (await worn()).map(([, ok]) => ok), [true]) }
    await p.waitForTimeout(4600); is('it stays on the one you press', await worn(), [['pomegranate.webp', true]])
    await p.click('#th0'); await p.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); await p.waitForTimeout(400)
    is('Azerbaijan by night', await worn(), [['azerbaijan-dark.webp', true]])
    const steps = () => p.evaluate(() => [...document.querySelectorAll('#job li')].map((l) => l.querySelector('img')?.alt ?? 'app'))
    is('who does the job', await steps(), ['Nino', 'Ali', 'app', 'Nino'])
    await p.click('#p-ali'); is('and the other way round', await steps(), ['Ali', 'Nino', 'app', 'Ali'])
    await p.click('#l-az'); await p.waitForTimeout(500); is('the theme stays when the language changes', await worn(), [['azerbaijan-dark.webp', true]])
    is('no name left out', await p.evaluate(() => /\{[nov]\}/.test(document.body.innerText)), false)
    is('four photos named', await p.evaluate(() => document.querySelectorAll('#photos a[href*="commons.wikimedia.org"]').length), 4)
  })(),
  (async () => {
    const p = await visit(null, { reducedMotion: 'reduce' }), pic = () => p.evaluate(() => document.querySelector('#heroface').toDataURL())
    const day = await pic(); await p.waitForTimeout(300); is('still when asked', day === await pic(), true)
    await p.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); await p.waitForTimeout(100)
    is('light edge at night', day !== await pic(), true)
  })(),
])
await b.close()
process.exitCode = fail ? 1 : 0
