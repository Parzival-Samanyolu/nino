// Opens the app that `pnpm dist` packaged, the way a person would, and checks what they'd meet:
// the first-run window, chats brought in from Xarı, then the main window, a chat answered by a stand-in model on this
// computer, and a terminal. Uses a throwaway profile. Pictures go to release/check/.
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { version } = require('../package.json')
const release = path.join(__dirname, '..', 'release')
const exe = {
  darwin: 'mac-universal/Nino.app/Contents/MacOS/Nino',
  win32: 'win-unpacked/Nino.exe',
  linux: 'linux-unpacked/nino',
}[process.platform]
// `node check-packaged.cjs <file>` checks another copy, such as an installed one.
const app = process.argv[2] || path.join(release, version, exe)
const shots = path.join(release, 'check')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function until(what, fn, ms = 60_000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn().catch(() => null)
    if (v) return v
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`)
    await sleep(300)
  }
}

/** Starts the app and gives `fn` a way to run code in its window. */
async function open(name, port, data, fn, extra = {}) {
  const env = { ...process.env, HARNESS_DATA_DIR: data, XB_TELEMETRY: '0', ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(app, [`--remote-debugging-port=${port}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  let exited = null
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  child.on('error', (e) => (exited = e.message))
  child.on('exit', (code, signal) => (exited ??= `it closed (${code ?? signal})`))
  let ws
  try {
    const page = await until(`the ${name} window`, async () => {
      if (exited) return { gone: exited }
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      return list.find((t) => t.type === 'page' && !/(quick|panel)\.html/.test(t.url))
    })
    if (page.gone) throw new Error(`The app did not stay open: ${page.gone}`)
    ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = () => no(new Error('No connection to the window')))))
    const waiting = new Map()
    let id = 0
    const click = async (x, y) => {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 })
    }
    ws.onmessage = (m) => {
      const r = JSON.parse(m.data)
      waiting.get(r.id)?.(r)
      waiting.delete(r.id)
    }
    const send = (method, params) => new Promise((ok) => (waiting.set(++id, ok), ws.send(JSON.stringify({ id, method, params }))))
    const run = async (expression) => {
      const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'The window reported an error')
      return result?.result?.value
    }
    const shot = async (file) => {
      const r = await Promise.race([send('Page.captureScreenshot', { format: 'png' }), sleep(10_000)])
      if (r?.result?.data) fs.writeFileSync(path.join(shots, `${process.platform}-${file}.png`), Buffer.from(r.result.data, 'base64'))
    }
    try {
      await fn({ run, shot, click })
    } catch (e) {
      await shot(`${name}-failed`)
      throw e
    }
  } catch (e) {
    console.error(out.slice(-4000))
    throw e
  } finally {
    ws?.close()
    if (!exited) child.kill()
    await until('the app to close', async () => exited, 10_000).catch(() => child.kill('SIGKILL'))
  }
}

/**
 * Presses Nino's icon in the Mac's menu bar, first as a mouse would, then the way VoiceOver does.
 * Gives what the Mac said about each try.
 */
function pressMenuBarIcon(how) {
  const script = `
    ObjC.import('CoreGraphics')
    const item = Application('System Events').processes.byName('Nino').menuBars[1].menuBarItems[0]
    const [x, y] = item.position(), [w, h] = item.size()
    if (${how === 'mouse'}) {
      const at = $.CGPointMake(x + w / 2, y + h / 2)
      for (const kind of [$.kCGEventMouseMoved, $.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp]) {
        const e = $.CGEventCreateMouseEvent($(), kind, at, $.kCGMouseButtonLeft)
        $.CGEventSetIntegerValueField(e, $.kCGMouseEventClickState, 1)
        $.CGEventPost($.kCGHIDEventTap, e)
        delay(0.2)
      }
    } else item.click()
    const m = $.CGEventGetLocation($.CGEventCreate($()))
    JSON.stringify({ icon: [x, y, w, h], mouse: [m.x, m.y] })`
  const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', script], { timeout: 20_000, encoding: 'utf8' })
  console.log(`    ${how}: ${(r.status === 0 ? r.stdout : r.stderr)?.trim()}`)
}

/** Runs code in another of the app's pages. */
async function ask(page, expression) {
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok) => (ws.onopen = ok))
  const answer = new Promise((ok) => (ws.onmessage = (m) => ok(JSON.parse(m.data).result?.result?.value)))
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
  return Promise.race([answer, sleep(5000)]).finally(() => ws.close())
}

async function main() {
  fs.mkdirSync(shots, { recursive: true })
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nino-check-'))
  const colors = { background: '#0a1420', rail: '#071019', panel: '#11202f', raised: '#1a2f42', line: '#22394e', outline: '#6e8ba3', text: '#edf5fa', quiet: '#9db5c6', accent: '#3fc3b8', onAccent: '#04211e', danger: '#ff8f86', added: '#86d58a' }
  const drawing = (box, d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><path fill="#1f8f86" d="${d}"/></svg>`
  const theme = { name: 'Test night', colors, stripe: ['#3fc3b8', '#e8b85a', '#1f5f9a'], border: { svg: drawing('0 0 32 48', 'M16 0L32 24L16 48L0 24Z') }, scene: { svg: drawing('0 0 1000 480', 'M0 300L250 240L500 320L760 230L1000 300V480H0Z') } }
  const model = http.createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    if (req.method !== 'POST') return res.setHeader('content-type', 'application/json').end('{"data":[{"id":"stand-in"}]}')
    res.setHeader('content-type', 'text/event-stream')
    const part = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', model: 'stand-in', choices: [{ index: 0, delta, finish_reason }] })}\n\n`)
    const messages = JSON.parse(body).messages
    if (/make me a theme/.test(JSON.stringify(messages.filter((m) => m.role === 'user').slice(-1))) && messages.at(-1).role === 'user') {
      part({ role: 'assistant', tool_calls: [{ index: 0, id: 'theme-1', type: 'function', function: { name: 'make_theme', arguments: JSON.stringify(theme) } }] })
      part({}, 'tool_calls')
      return res.end('data: [DONE]\n\n')
    }
    const last = messages.at(-1)
    const asked = JSON.stringify(messages.findLast((m) => m.role === 'user')?.content ?? '')
    const step = messages.length - 1 - messages.findLastIndex((m) => m.role === 'user')
    const call = (name, args) => {
      part({ role: 'assistant', tool_calls: [{ index: 0, id: `${name}-${messages.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
      part({}, 'tool_calls')
      return res.end('data: [DONE]\n\n')
    }
    // A whole job: she hands it over, his first try fails the check, his second passes, and she looks it over.
    if (/The shop adds up wrong/.test(asked) && last.role === 'user') return call('start_work', { title: 'Fix the shop', instructions: 'JOB: sum.js should add', project: 'shop', check: 'node check.js' })
    if (/JOB: sum\.js/.test(asked) && !/handed over/.test(asked) && step < 4) return [() => call('read_file', { path: 'sum.js' }), () => call('edit_file', { path: 'sum.js', old_string: 'a - b', new_string: 'a * b' })][step / 2 | 0]()
    if (/and it failed/.test(asked) && step < 6) return [() => call('read_file', { path: 'sum.js' }), () => call('edit_file', { path: 'sum.js', old_string: 'a * b', new_string: 'a + b' }), () => call('preview', { path: '.', title: 'Shop' })][step / 2 | 0]()
    if (/which you handed over/.test(asked) && last.role === 'user') return call('review_work', { id: /\(id ([\w-]+)\)/.exec(asked)[1] })
    const says = /which you handed over/.test(asked) ? (/a \+ b/.test(JSON.stringify(last.content)) ? 'The shop adds up again.' : `Not right: ${last.content}`) : /live preview/.test(asked) ? (/button “Buy”/.test(asked) ? 'I see the Buy button.' : asked) : 'The packaged app works.'
    part({ role: 'assistant', content: says })
    part({}, 'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise((r) => model.listen(0, '127.0.0.1', r))
  try {
    await open('first-run', 9341, path.join(work, 'new'), async ({ run, shot }) => {
      await until('the first-run screen', () => run(`!!document.querySelector('.onboard')`))
      await shot('first-run')
      console.log('ok  first run')
    })

    // The folder's own letters matter: Windows once closed the app over them.
    const xari = path.join(work, 'Xarı Bülbül')
    fs.mkdirSync(path.join(xari, 'sessions'), { recursive: true })
    fs.writeFileSync(path.join(xari, 'settings.json'), '{}')
    fs.writeFileSync(path.join(xari, 'sessions', 'one.json'), JSON.stringify({ meta: { id: 'one', title: 'Köhnə söhbət', cwd: work, model: { providerId: 'x', modelId: 'y' }, createdAt: 1, updatedAt: 2 }, messages: [{ role: 'user', content: 'salam' }], todos: [] }))
    await open('from-xari', 9343, path.join(work, 'moved'), async ({ run, shot }) => {
      await until('the first-run screen', () => run(`!!document.querySelector('.onboard')`))
      const report = await run(`window.harness.importXari()`)
      if (report?.chats !== 1) throw new Error(`The Xarı chat did not come along: ${JSON.stringify(report)}`)
      await shot('from-xari')
      console.log('ok  chats from Xarı')
    }, { NINO_IMPORT_FROM: xari })

    const data = path.join(work, 'used')
    const code = fs.realpathSync.native(work) + path.sep + 'shop'
    fs.mkdirSync(data)
    fs.mkdirSync(code)
    fs.writeFileSync(path.join(code, 'sum.js'), 'exports.sum = (a, b) => a - b\n')
    fs.writeFileSync(path.join(code, 'check.js'), "if (require('./sum.js').sum(2, 3) !== 5) { console.log('2 + 3 is not', require('./sum.js').sum(2, 3)); process.exit(1) }\n")
    fs.writeFileSync(path.join(code, 'index.html'), '<!doctype html><title>Shop</title><body style="font:20px sans-serif;padding:40px;background:#fdf6e8"><h1>Shop</h1><button style="font:inherit;position:absolute;left:40px;top:120px;width:200px;height:80px">Buy</button>')
    fs.writeFileSync(
      path.join(data, 'settings.json'),
      JSON.stringify({
        app: { onboarded: true, layoutChosen: true, lastWorkspace: code, openWorkspaces: [code], recentWorkspaces: [code] },
        providers: [{ id: 'stand-in', name: 'Stand-in', baseUrl: `http://127.0.0.1:${model.address().port}/v1`, requiresKey: false }],
        models: { default: { providerId: 'stand-in', modelId: 'stand-in' } },
        appearance: { theme: 'dark', language: 'en' },
        memory: { autoReview: false },
        permissions: { mode: 'auto' },
      }),
    )
    await open('main', 9342, data, async ({ run, shot, click }) => {
      await until('the main window', () => run(`!!document.querySelector('.rail') && !!document.querySelector('.composer textarea')`))
      if (!(await run(`!!document.querySelector('.home-hello')`))) throw new Error('The main chat is not what opens first')
      console.log('ok  main window')
      // Settings from before the color themes: the main one is on, with its pictures from the app's own files.
      const look = await until('the Azerbaijan theme', () => run(`document.documentElement.dataset.look`))
      if (look !== 'azerbaijan') throw new Error(`The app opened in the wrong theme: ${look}`)
      const themes = await run(`(async () => {
        const seen = []
        for (const id of ['azerbaijan', 'carpet', 'yanar-dag', 'old-city', 'sheki', 'goygol', 'paper', 'caspian', 'pomegranate']) {
          const t = await window.harness.themes.info(id)
          for (const l of [t.light, t.dark]) for (const p of l ? [l.border, l.pattern, l.scene, l.send] : []) if (p) { const i = new Image(); i.src = p.image; await i.decode() }
          seen.push(id)
        }
        return seen.length
      })()`)
      if (themes !== 9) throw new Error(`Only ${themes} themes can be read`)
      await sleep(600)
      await shot('start')
      console.log('ok  nine themes with their pictures')
      // The system draws the window buttons, so only a picture of the screen shows them.
      if (process.platform === 'darwin') {
        await sleep(1500)
        const r = spawnSync('screencapture', ['-x', path.join(shots, 'darwin-screen.png')], { timeout: 20_000 })
        if (r.status !== 0) console.log(`no picture of the screen: ${r.stderr}`)
      }

      await run(`(() => {
        const box = document.querySelector('.composer textarea')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Hello')
        box.dispatchEvent(new Event('input', { bubbles: true }))
        setTimeout(() => box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })), 200)
      })()`)
      await until('an answer in the chat', () => run(`document.body.innerText.includes('The packaged app works.')`))
      await sleep(800)
      await shot('chat')
      console.log('ok  chat')

      await run(`window.harness.agent.send('make me a theme')`)
      await until('the theme she makes', () => run(`document.documentElement.dataset.look === 'draft' && document.documentElement.dataset.parts === 'stripe border scene'`))
      await run(`window.harness.themes.keep()`)
      await until('the kept theme', () => run(`document.documentElement.dataset.look === 'my:test-night'`))
      await sleep(600)
      await shot('own-theme')
      console.log('ok  a theme made in the chat and kept')

      await run(`window.harness.agent.send('The shop adds up wrong')`)
      await until('the job she handed over', () => run(`document.body.innerText.includes('The shop adds up again.')`))
      if (!/a \+ b/.test(fs.readFileSync(path.join(code, 'sum.js'), 'utf8'))) throw new Error('The job is said to be done, and the file is not fixed')
      console.log('ok  a job handed over, sent back by its check, fixed and looked over')
      if (await run(`!!document.querySelector('.side-preview')`)) throw new Error('A job opened the preview by itself')
      await run(`document.querySelector('.preview-open').click()`)
      await until('the live preview', () => run(`!!document.querySelector('.side-preview iframe.in')`))
      await sleep(600)
      await shot('preview')
      await run(`document.querySelector('.preview-pick').click()`)
      await sleep(1000)
      const at = await run(`(() => { const r = document.querySelector('.side-preview iframe').getBoundingClientRect(); return [r.x + 100, r.y + 160] })()`)
      await click(at[0], at[1])
      await until('what should change', () => run(`!!document.querySelector('.preview-ask')`), 15_000)
      await shot('preview-ask')
      await run(`(() => {
        const box = document.querySelector('.preview-ask textarea')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Bigger')
        box.dispatchEvent(new Event('input', { bubbles: true }))
        setTimeout(() => box.form.requestSubmit(), 200)
      })()`)
      await until('the clicked part in the chat', () => run(`document.body.innerText.includes('I see the Buy button.')`))
      await run(`window.harness.preview.open(false)`)
      console.log('ok  live preview, and a click on a part of it')

      if (process.platform === 'darwin') {
        const pages = async () => (await fetch('http://127.0.0.1:9342/json')).json()
        let panel = null
        for (const how of ['mouse', 'press']) {
          pressMenuBarIcon(how)
          panel = await until('the menu bar panel', async () => (await pages()).find((t) => t.url.includes('panel.html')), 5000).catch(() => null)
          await sleep(1000)
          spawnSync('screencapture', ['-x', path.join(shots, `darwin-menu-bar-${how}.png`)], { timeout: 20_000 })
          if (panel) break
        }
        if (panel) console.log(`    panel: ${await ask(panel, `JSON.stringify({ at: [screenX, screenY, innerWidth, innerHeight], screen: [screen.width, screen.availTop], shown: document.visibilityState, focus: document.hasFocus(), open: !!document.querySelector('.panel.open'), says: document.body.innerText.split('\\n') })`)}`)
        console.log(panel ? 'ok  menu bar panel' : '    the panel was not seen')
      }

      await run(`(async () => {
        const { settings } = await window.harness.getState()
        settings.appearance.character = 'ali'
        await window.harness.settings.set(settings)
      })()`)
      await sleep(500)
      const logs = fs.readdirSync(path.join(data, 'logs')).map((f) => fs.readFileSync(path.join(data, 'logs', f), 'utf8')).join('')
      await run('location.reload()')
      await until('the window to go by the name Ali', () => run(`document.title === 'Ali' && !!document.querySelector('.composer textarea')`))
      await shot('ali')
      if (process.platform !== 'linux' && logs.includes('No tray icon')) throw new Error('The tray icon could not be made')
      if (logs.includes('icon could not be read')) throw new Error('The character icon is missing from the app')
      if (process.platform === 'darwin' && !logs.includes('The Dock shows ali')) throw new Error('The Dock icon did not change')
      console.log('ok  character icon')

      await run(`(async () => {
        window.checkOutput = ''
        window.harness.onEvent((e) => { if (e.type === 'term_data') window.checkOutput += e.data })
        const id = await window.harness.term.open(${JSON.stringify(code)}, 80, 24)
        setTimeout(() => window.harness.term.write(id, 'echo 6x7=$((6*7))\\r'), 2500)
      })()`)
      await until('the terminal', () => run(`window.checkOutput.includes('6x7=42')`))
      console.log('ok  terminal')
    })
  } finally {
    model.close()
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 })
  }
}

main().catch((e) => {
  console.error(`FAILED  ${e.message}`)
  process.exitCode = 1
})
