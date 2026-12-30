{
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)]
const { CAST, painter, still } = NinoFaces
const calm = matchMedia('(prefers-reduced-motion: reduce)')
// The newest version, as of when the page was made. On the web the page asks GitHub for a newer one (see newest).
const REPO = 'Parzival-Samanyolu/nino', FILES_AT = `https://github.com/${REPO}/releases/download/`
let version = '0.0.8'
const FILES = {
  mac: { name: 'Mac', end: '.dmg', url: FILES_AT + 'v0.0.8-alpha/Nino-0.0.8-alpha-mac-universal.dmg', size: 237 },
  win: { name: 'Windows', end: '.exe', url: FILES_AT + 'v0.0.8-alpha/Nino-0.0.8-alpha-win-x64.exe', size: 106 },
  linux: { name: 'Linux', end: '.AppImage', url: FILES_AT + 'v0.0.8-alpha/Nino-0.0.8-alpha-linux-x86_64.AppImage', size: 132 },
}
const ICON = {
  chats: 'M5 3h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9.5L5 19.8V16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
  projects: 'M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  tasks: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 8.5l1.3 1.3L10.8 7M13.5 8.5H17M7 15l1.3 1.3 2.5-2.8M13.5 15H17',
  automations: 'M4.5 3H9a1.5 1.5 0 0 1 1.5 1.5V9A1.5 1.5 0 0 1 9 10.5H4.5A1.5 1.5 0 0 1 3 9V4.5A1.5 1.5 0 0 1 4.5 3ZM15 13.5h4.5A1.5 1.5 0 0 1 21 15v4.5a1.5 1.5 0 0 1-1.5 1.5H15a1.5 1.5 0 0 1-1.5-1.5V15a1.5 1.5 0 0 1 1.5-1.5ZM6.75 10.5v4.25a2.5 2.5 0 0 0 2.5 2.5h4.25',
  media: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM10 9.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM4 18l5-5 4 4 3-3 4 4',
  plus: 'M12 5v14M5 12h14', send: 'M12 19V5M6 11l6-6 6 6', shield: 'M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6Z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15ZM10 21h4', mail: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3.5 7l8.5 6.5L20.5 7', clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3.5 2',
  settings: 'M10.33 5.30L10.55 2.81A9.3 9.3 0 0 1 13.45 2.81L13.67 5.30A6.9 6.9 0 0 1 15.55 6.09L17.47 4.48A9.3 9.3 0 0 1 19.52 6.53L17.91 8.45A6.9 6.9 0 0 1 18.70 10.33L21.19 10.55A9.3 9.3 0 0 1 21.19 13.45L18.70 13.67A6.9 6.9 0 0 1 17.91 15.55L19.52 17.47A9.3 9.3 0 0 1 17.47 19.52L15.55 17.91A6.9 6.9 0 0 1 13.67 18.70L13.45 21.19A9.3 9.3 0 0 1 10.55 21.19L10.33 18.70A6.9 6.9 0 0 1 8.45 17.91L6.53 19.52A9.3 9.3 0 0 1 4.48 17.47L6.09 15.55A6.9 6.9 0 0 1 5.30 13.67L2.81 13.45A9.3 9.3 0 0 1 2.81 10.55L5.30 10.33A6.9 6.9 0 0 1 6.09 8.45L4.48 6.53A9.3 9.3 0 0 1 6.53 4.48L8.45 6.09A6.9 6.9 0 0 1 10.33 5.30ZM14.9 12a2.9 2.9 0 1 1-5.8 0 2.9 2.9 0 0 1 5.8 0Z',
}
const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`
const save = (k, v) => { try { localStorage.setItem(k, v) } catch {} }
const read = (k) => { try { return localStorage.getItem(k) } catch { return null } }

// ---------- who, which language, which computer ----------
let who = 'nino'
const prefer = navigator.languages?.map((l) => l.slice(0, 2).toLowerCase()).find((l) => STRINGS[l])
let lang = STRINGS[read('nino-lang')] ? read('nino-lang') : prefer || 'en'
const ua = navigator.userAgent
const phone = /iPhone|iPad|Android/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1)
const here = phone ? null : /Windows/.test(ua) ? 'win' : /Mac/.test(ua) ? 'mac' : /Linux|X11/.test(ua) ? 'linux' : null
let os = here || 'mac'
const names = (s) => s.replaceAll('{n}', CAST[who].name).replaceAll('{o}', CAST[who === 'nino' ? 'ali' : 'nino'].name).replaceAll('{v}', version)
const t = (k) => { const v = k.split('.').reduce((o, p) => o[p], STRINGS[lang]); return typeof v === 'string' ? names(v) : v }

// ---------- faces: the app's drawing and moods, painted on canvases while on screen ----------
const faces = []
const WHOLE = [-60, 0, 720, 600]
// Dark or light, looked up when it changes and not on every frame.
let dark = false
const look = () => { const set = document.documentElement.dataset.theme; dark = set ? set === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches }
look()
const themed = () => { look(); for (const f of faces) f.still(); if (worn === 0 && $('#wear picture')) putOn(0) }
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', themed)
const themeMO = new MutationObserver(themed); themeMO.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
function face(el, get, { whole, light = () => false } = {}) {
  const ctx = el.getContext('2d'), players = {}
  const f = { el, mood: 'idle', seen: false, x: 0, y: 0 }
  const box = () => (whole ? WHOLE : CAST[get()].who.face.split(' ').map(Number))
  const now = () => (players[get()] ??= painter(get(), CAST[get()].who.facing))
  f.still = () => el.width > 1 && now().still(ctx, f.mood, box(), light())
  f.frame = (t) => {
    const p = now()
    p.set(f.mood)
    // Where her eyes are on the screen, from the last measured place and how far the page has moved since.
    p.frame(ctx, t, box(), light(), pointer.seen ? { x: near((pointer.x - f.x) / (innerWidth / 3)), y: near((pointer.y - f.y + scrollY) / (innerHeight / 2.5)) } : undefined)
  }
  f.measure = () => {
    const r = el.getBoundingClientRect(), b = box()
    f.x = r.x + r.width / 2; f.y = r.y + scrollY + r.height * .35
    // Sharp enough for any screen, and never more dots than a phone can fill sixty times a second.
    const w = Math.round(Math.min(el.offsetWidth * Math.min(devicePixelRatio || 1, 3), whole ? (phone ? 1060 : 1700) : 300)), h = Math.round(w * b[3] / b[2])
    if (w && (el.width !== w || el.height !== h)) { el.width = w; el.height = h; f.still() }
  }
  new IntersectionObserver((e) => { f.seen = e.at(-1).isIntersecting; if (f.seen) f.measure(); go() }, { rootMargin: '60px' }).observe(el)
  const sizeRO = new ResizeObserver(f.measure); sizeRO.observe(el)
  el.width = 1
  faces.push(f)
  return f
}
const near = (v) => Math.max(-1, Math.min(1, v))
const pointer = { x: 0, y: 0, seen: false }
for (const e of ['pointermove', 'pointerdown']) addEventListener(e, (ev) => { pointer.x = ev.clientX; pointer.y = ev.clientY; pointer.seen = true; stir() }, { passive: true })
// One clock for all of them, and it rests when no face is on screen. A device that misses pictures now and then
// gets every other one, evenly: a steady 30 a second looks calmer than a jumpy 45.
let clock = 0, last = 0, tock = 0, step = 1, turnNo = 0, count = 0, sum = 0, squares = 0, bad = 0
const pace = (gap) => {
  if (step > 1 || gap > 200) return
  count++; sum += gap; squares += gap * gap
  if (count < 40) return
  const mean = sum / count, uneven = Math.sqrt(squares / count - mean * mean)
  count = sum = squares = 0
  bad = mean > 19 && uneven > 4 ? bad + 1 : 0
  if (bad > 1) step = 2
}
const tick = (now) => {
  clock = 0
  if (calm.matches || document.hidden || !faces.some((f) => f.seen)) return
  clock = requestAnimationFrame(tick)
  pace(now - tock); tock = now
  if (now - last < 11 || turnNo++ % step) return // screens of 120 a second: every other one
  last = now
  for (const f of faces) if (f.seen) f.frame(now / 1000)
}
const go = () => { if (!clock) clock = requestAnimationFrame(tick) }
document.addEventListener('visibilitychange', go)

const stand = $('.stand')
const hero = face($('#heroface'), () => who, { whole: true, light: () => dark })
const inWin = face($('#winface'), () => who)
const picks = { nino: face($('#p-nino canvas'), () => 'nino', { whole: true }), ali: face($('#p-ali canvas'), () => 'ali', { whole: true, light: () => true }) }
$('.party').innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="--i:${i};--a:${i * 360 / 14}deg"></i>`).join('')
const setR = () => $('.party').style.setProperty('--r', -stand.clientWidth * .36 + 'px')
const partyRO = new ResizeObserver(setR); partyRO.observe(stand)

// Her mood at the top: she wakes up, says hello, then follows your pointer, and nods off if nothing moves.
let back, nap
const mood = (m, ms) => {
  hero.mood = m; stand.dataset.mood = m
  clearTimeout(back)
  if (ms) back = setTimeout(() => mood('idle'), ms)
  if (calm.matches) hero.still()
}
const stir = () => {
  clearTimeout(nap)
  if (hero.mood === 'sleepy' && awake) mood('happy', 1200)
  nap = setTimeout(() => hero.mood === 'idle' && mood('sleepy'), 40000)
}
let awake = calm.matches
const hello = () => { awake = true; mood('talking', 2300); stir() }

// ---------- the page in one language ----------
const LOGOS = /*LOGOS*/{}
const MAKERS = [['Claude', 'anthropic'], ['ChatGPT', 'openai'], ['Gemini', 'google'], ['Mistral', 'mistral'], ['Grok', 'xai'], ['GLM', 'zai'], ['OpenRouter', 'openrouter'], ['Ollama', 'ollama'], ['Groq', 'groq'], ['Cerebras', 'cerebras'], ['NVIDIA', 'nvidia'], ['LM Studio', 'lmstudio']]
const IMG = /*IMG*/{}
const PICS = [['tea', 1], ['mist', 1.5], ['carpet', .667], ['voice', 1], ['lighthouse', 1.5], ['pomegranate', 1], ['city', 1.5], ['plant', .667]]
$('#makers').innerHTML = MAKERS.map(([n, k]) => `<li>${LOGOS[k]}${n}</li>`).join('')
$('.langs').innerHTML = Object.keys(STRINGS).map((l) => `<button type="button" id="l-${l}" lang="${l}" title="${STRINGS[l].lang}" aria-label="${STRINGS[l].lang}">${l.toUpperCase()}</button>`).join('')
$('#strip').innerHTML = `<div class="track">${PICS.map(([k, r]) => k === 'voice'
  ? `<figure class="voice" style="--r:${r}"><div class="bars">${Array.from({ length: 34 }, (_, i) => `<i style="--i:${i};--h:${Math.round(18 + 78 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * .43)))}"></i>`).join('')}</div><span data-t="voiceT"></span><figcaption data-t="voice"></figcaption></figure>`
  : `<figure style="--r:${r}"><img src="${IMG[k]}" data-alt="pics.${k}" alt=""><figcaption data-t="pics.${k}"></figcaption></figure>`).join('')}</div>`

// The nine themes: pictures of the real app, files of their own beside the page. Azerbaijan is light or dark like the page.
const THEMES = ['azerbaijan', 'carpet', 'yanar-dag', 'old-city', 'sheki', 'goygol', 'paper', 'caspian', 'pomegranate']
// Where the traced scenes come from: theme, photo, who, licence.
const PHOTOS = [[2, 'Yanar_Dagh.JPG', 'Frokor', '3.0'], [3, 'Shamakhi_gates_of_the_Fortress_of_Baku.jpg', 'Interfase', '3.0'], [4, 'Palace_of_Shaki_Khans_(%C5%9E%C9%99ki_xan_saray%C4%B1).jpg', 'Petar Milošević', '4.0'], [5, 'Lake_Goy-Gol_and_Kapaz_mountain.jpg', 'GulyaH', '4.0']]
let worn = 0, turns = 0, wearing = false
const wear = $('#wear')
function putOn(i) {
  worn = i
  for (const b of $$('#themes button')) b.setAttribute('aria-pressed', +b.dataset.i === i)
  const name = 'themes/' + THEMES[i] + (i === 0 && dark ? '-dark' : ''), alt = t('inApp').replace('{x}', t('names')[i])
  let p = $$('picture', wear).find((x) => x.dataset.look === name)
  if (!p) {
    p = document.createElement('picture')
    p.dataset.look = name
    p.innerHTML = `<source media="(max-width:700px)" srcset="${name}-phone.webp" width="1000" height="1146"><img src="${name}.webp" width="1920" height="1200" alt="">`
    wear.append(p)
  }
  $('img', p).alt = alt
  // It comes over the last one once it is there, so nothing flashes.
  const show = () => { if (worn === i) for (const x of $$('picture', wear)) x.classList.toggle('on', x.dataset.look === name) }
  $('img', p).decode().then(show, show)
}
$('#themes').onclick = (e) => { const b = e.target.closest('button'); if (b) { clearInterval(turns); turns = -1; putOn(+b.dataset.i) } }
// Until you press a name, it shows them by itself, one after the other, while you can see them.
const wearIO = new IntersectionObserver((e) => {
  wearing = e.at(-1).isIntersecting
  if (wearing && !$('picture', wear)) putOn(0)
  if (wearing && !turns && !calm.matches) turns = setInterval(() => wearing && !document.hidden && putOn((worn + 1) % THEMES.length), 4200)
}, { rootMargin: '200px' })
wearIO.observe(wear)

// Words that must not break or run together.
const tidy = (s) => s.replace(/e-posta[\p{L}]*/gu, '<span class="nb">$&</span>').replace(/Xarı/g, '<span class="xari">$&</span>')
const on = [true, true, true]
function write() {
  document.documentElement.lang = lang
  document.title = CAST[who].name
  $('.hero').dataset.who = who
  for (const el of $$('[data-t]')) el.innerHTML = tidy(t(el.dataset.t))
  for (const el of $$('[data-name]')) el.textContent = CAST[who].name
  for (const el of $$('[data-label]')) el.setAttribute('aria-label', t(el.dataset.label))
  for (const el of $$('[data-alt]')) el.alt = t(el.dataset.alt)
  if ($('#tasks')) $('#tasks').alt = t('tasksAlt')
  hero.el.setAttribute('aria-label', CAST[who].name)
  for (const b of $$('.langs button')) b.setAttribute('aria-pressed', b.lang === lang)
  links()
  $('#says').innerHTML = t('says').map(([q, n, w], i) => `<li><q>${q}</q><div class="row">${icon(['mail', 'bell', 'clock'][i])}<span><b>${n}</b><small>${w}</small></span><button type="button" role="switch" id="sw${i}" aria-checked="${on[i]}" aria-label="${n}"></button></div></li>`).join('')
  // Who does each step: the one you talk to, the other one, the app itself, and back.
  const other = who === 'nino' ? 'ali' : 'nino', by = (k) => `<img src="${still(CAST[k].who)}" alt="${CAST[k].name}">`
  $('#job').innerHTML = t('job').map((x, i) => `<li>${[by(who), by(other), `<i>${icon('tasks')}</i>`, by(who)][i]}<span>${names(x)}</span></li>`).join('')
  $('#live').alt = t('liveAlt')
  $('#briefli').innerHTML = t('briefLi').map((x) => `<li>${x}</li>`).join('')
  $('#themes').innerHTML = t('names').map((n, i) => `<li><button type="button" id="th${i}" data-i="${i}" aria-pressed="${i === worn}">${n}</button></li>`).join('')
  if ($('picture', wear)) putOn(worn)
  $('#make').alt = t('ownAlt')
  $('#photos').innerHTML = PHOTOS.map(([i, file, by, v]) => `<a href="https://commons.wikimedia.org/wiki/File:${file}">${t('names')[i]}</a>, ${by}, <a href="https://creativecommons.org/licenses/by-sa/${v}/">CC BY-SA ${v}</a>`).join('; ') + '.'
  $('#rules').innerHTML = t('rules').map((x) => `<li>${x}</li>`).join('')
  for (const [k, f] of Object.entries(picks)) {
    const b = $('#p-' + k), mine = k === who
    b.setAttribute('aria-pressed', mine)
    $('span', b).textContent = t(mine ? 'answers' : 'helps')
    f.still()
  }
  hero.still(); inWin.measure(); inWin.still()
  shell()
}
function links() {
  const dl = $('#dl')
  dl.textContent = here ? t('dl').replace('{os}', FILES[here].name) : t('dlPhone')
  dl.href = here ? FILES[here].url : '#get'
  $('#also').textContent = t('also')[here || 'phone']
  $('.hello [data-t=alpha]').textContent = t('alpha')
  system(os)
}
function system(k) {
  os = k
  for (const b of $$('.tabs button')) b.setAttribute('aria-pressed', b.dataset.os === k)
  $('#dl2').textContent = t('dl').replace('{os}', FILES[k].name)
  $('#dl2').href = FILES[k].url
  $('#size').textContent = `${t('alpha')} · ${t('sys')[k]} · ${FILES[k].size} MB`
  $('#steps').innerHTML = t('steps')[k].map((x) => `<li><span>${x}</span></li>`).join('')
}

// ---------- the app's main chat, playing ----------
const log = $('#log'), typed = $('#typed'), ask = $('#ask'), says = $('.says'), dot = $('.dot'), ctl = $('#ctl')
const CODE = "import { test } from 'node:test'\n\ntest('goes back to where you came from', () =&gt; {})\ntest('ignores links to other sites', () =&gt; {})"
let run = 0, paused = false, ended = false, answer = null
const status = (m, text = '', busy = false) => { inWin.mood = m; says.textContent = text; says.classList.toggle('busy', busy); dot.hidden = !answer; if (calm.matches) inWin.still() }
const add = (cls, html, fresh = true) => { const d = document.createElement('div'); d.className = cls + (fresh ? ' new' : ''); d.innerHTML = html; log.append(d); return d }
const list = (p, li, n = '') => `${p}<ul class="${n}">${li.map((x) => `<li>${x}</li>`).join('')}</ul>`
const empty = () => { typed.classList.remove('on'); typed.textContent = t('app.ph'); $('.send')?.classList.remove('on', 'hit') }
function shell() {
  $('.rail').innerHTML = `<span><i><img src="${still(CAST[who].who)}" alt=""></i><em>${CAST[who].name}</em></span>` + ['chats', 'tasks', 'projects', 'automations', 'media'].map((k) => `<span><i>${icon(k)}</i><em>${t('app.' + k)}</em></span>`).join('') + `<span><i>${icon('settings')}</i></span>`
  $('.tools').innerHTML = `<span class="plus">${icon('plus')}</span><span class="think">${t('app.think')}</span><span>${icon('shield')}${t('app.ask')}</span><span class="send">${icon('send')}</span>`
  reset()
}
function reset() {
  run++; ended = false; answer = null; ask.hidden = true; log.innerHTML = ''
  add('nino-says', list(t('brief'), t('briefLi')), false)
  add('me', t('d.q1'), false); add('nino-says', t('d.a1'), false)
  empty(); status('thinking', t('app.working'), true)
  label()
  if (calm.matches) { add('me', t('d.q2'), false); add('nino-says', list(t('d.a2'), t('d.a2li'), 'n'), false); approve(run) }
  else if (watching) play()
}
const label = () => { ctl.textContent = t(ended ? 'again' : paused ? 'play' : 'pause'); ctl.hidden = calm.matches && !ended }
const wait = async (ms, me) => { let left = ms; while (left > 0) { await new Promise((r) => setTimeout(r, 60)); if (me !== run) throw 0; if (!paused && watching && !document.hidden) left -= 60 } }
let watching = false
async function speak(html, me, m = 'talking') {
  const d = add('nino-says', html), was = inWin.mood
  inWin.mood = m
  await wait(1100, me); inWin.mood = was
  return d
}
async function play() {
  const me = ++run
  try {
    await wait(1500, me)
    typed.classList.add('on'); typed.textContent = ''
    const words = [...t('d.q2')]
    for (let i = 0; i < words.length; i++) { typed.textContent += words[i]; if (i === 1) $('.send').classList.add('on'); await wait(60, me) }
    await wait(450, me)
    $('.send').classList.add('hit'); await wait(160, me)
    empty(); add('me', t('d.q2'))
    await wait(1200, me)
    await speak(list(t('d.a2'), t('d.a2li'), 'n'), me)
    await wait(2300, me)
    await approve(me)
  } catch (e) { if (e !== 0) throw e }
}
// The app asks here; you can answer, and if you don't, the demo presses Allow after a while.
async function approve(me) {
  answer = {}
  ask.hidden = false
  ask.innerHTML = `<div><span><small>${t('d.job')}</small><b>${t('app.wants')}</b></span><span class="acts"><button type="button" id="a-no">${t('app.deny')}</button><button type="button" id="a-always">${t('app.always')}</button><button type="button" id="a-yes" class="yes">${t('app.allow')}</button></span></div><pre>${CODE}</pre>`
  status('listening', t('app.wait'))
  const got = new Promise((r) => { $('#a-no').onclick = () => r(false); $('#a-yes').onclick = $('#a-always').onclick = () => r(true) })
  const yes = await (calm.matches ? got : Promise.race([got, wait(9000, me).then(() => true)]))
  if (me !== run) return
  answer = null; ask.hidden = true
  if (!yes) { status('idle'); await speak(t('d.no'), me); return finish() }
  status('thinking', t('app.working'), true)
  if (!calm.matches) await wait(1700, me)
  add('nino-says', list(t('d.a3'), t('d.a3li')))
  const did = add('did', `<span>${t('app.files')}</span><button type="button" id="undo">${t('app.undo')}</button>`)
  $('button', did).onclick = () => { did.innerHTML = `<span>${t('app.undone')}</span>`; status('idle', '') }
  status('happy', t('app.done'))
  finish()
}
const finish = () => { ended = true; label() }
ctl.onclick = () => { if (ended) return reset(); paused = !paused; label() }
let begun = false
const winIO = new IntersectionObserver((e) => { watching = e.at(-1).isIntersecting; if (watching && !begun && !calm.matches) { begun = true; play() } }, { threshold: .35 })
winIO.observe($('#win'))

// ---------- what you press ----------
$('.langs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; lang = b.lang; save('nino-lang', lang); write(); awake = true; mood('talking', 1800) }
$('#says').onclick = (e) => { const b = e.target.closest('[role=switch]'); if (!b) return; const i = +b.id.slice(2); on[i] = !on[i]; b.setAttribute('aria-checked', on[i]) }
$('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) system(b.dataset.os) }
$('.two').onclick = (e) => {
  const b = e.target.closest('button'); if (!b || b.dataset.who === who) return
  who = b.dataset.who; write()
  picks[who].mood = 'talking'; clearTimeout(b.timer); b.timer = setTimeout(() => { picks[b.dataset.who].mood = 'idle' }, 1500)
}
$('#dl').addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && mood('happy'))
$('#dl').addEventListener('pointerleave', () => hero.mood === 'happy' && mood('idle'))
$('#dl').addEventListener('click', () => mood('celebrating', 3200))

// The pictures drift by themselves, without this script's help, until you take hold of them.
const strip = $('#strip'), track = $('.track')
let drift = null
const hold = () => {
  if (!drift) return
  const x = new DOMMatrixReadOnly(getComputedStyle(track).transform).m41
  drift.cancel(); drift = null
  strip.scrollLeft = -x
}
const stripIO = new IntersectionObserver((e) => {
  const seen = e.at(-1).isIntersecting
  if (seen && drift === null && !stripIO.begun && !calm.matches && track.animate) {
    stripIO.begun = true
    const far = track.offsetWidth - strip.clientWidth
    if (far > 0) { drift = track.animate([{ transform: 'none' }, { transform: `translateX(${-far}px)` }], { duration: far / 27 * 1000, fill: 'forwards' }); drift.onfinish = hold }
  } else if (drift) seen ? drift.play() : drift.pause()
})
stripIO.observe(strip)
for (const e of ['pointerdown', 'wheel', 'touchstart', 'keydown', 'focus']) strip.addEventListener(e, hold, { passive: true })
addEventListener('resize', hold)

// ---------- clips of the real app: they show once their files are in src/clips (see README) ----------
const CLIPS = /*CLIPS*/{}
for (const box of $$('[data-clip]')) {
  const c = CLIPS[box.dataset.clip + (innerWidth <= 700 ? '-phone' : '')] || CLIPS[box.dataset.clip]
  if (!c) continue
  const v = Object.assign(document.createElement('video'), { src: c.src, poster: c.poster || '', muted: true, loop: true, playsInline: true, preload: 'none', controls: calm.matches })
  v.setAttribute('aria-label', t('app.window'))
  $('picture', box)?.remove(); box.prepend(v); box.hidden = false
  new IntersectionObserver((e) => { if (calm.matches) return; e.at(-1).isIntersecting ? v.play().catch(() => { v.controls = true }) : v.pause() }, { threshold: .3 }).observe(v)
}
if (/*ALLMADE*/false) $('#sample').remove()

// ---------- always the newest version ----------
// GitHub lists alphas too. A release counts once all three files are there; until then the last one stays.
async function newest() {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=10`, { headers: { accept: 'application/vnd.github+json' } })
  if (!r.ok) return
  for (const x of await r.json()) {
    const found = Object.entries(FILES).map(([k, f]) => [k, x.assets?.find((a) => a.name.endsWith(f.end) && a.browser_download_url.startsWith(FILES_AT))])
    if (x.draft || !/^v\d+\.\d+\.\d+(-[\w.]+)?$/.test(x.tag_name) || found.some(([, a]) => !a)) continue
    version = x.tag_name.slice(1).split('-')[0]
    for (const [k, a] of found) Object.assign(FILES[k], { url: a.browser_download_url, size: Math.round(a.size / 1e6) })
    return links()
  }
}
newest().catch(() => {}) // offline, or GitHub is busy: the links above still work

write()
hero.mood = 'idle'
go()
if (!calm.matches) { mood('sleepy'); setTimeout(hello, 900) }
calm.addEventListener?.('change', () => { hold(); write(); go() })
}
