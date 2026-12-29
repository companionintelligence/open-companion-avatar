import '@fontsource/manrope/latin-400.css'
import '@fontsource/manrope/latin-700.css'
import './style.css'
import { stage } from './stage'
import {
  articulation,
  bookmark,
  caption,
  clamp,
  inventory,
  parseTurns,
  recall,
  recordings,
  total,
  type Turn
} from './story'
const byId = (key: string) => document.getElementById(key)!
const btn = (key: string) => byId(key) as HTMLButtonElement
const toggle = btn('toggle'),
  start = btn('start'),
  memory = btn('memory')
const root = document.querySelector('main')!
const params = new URLSearchParams(location.search)
const replay = params.has('replay')
const live = params.get('live') === 'home'
const path = (d: string) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'
const playIcon = path('M6 4L20 12 6 20Z')
const pauseIcon = path('M8 5V19M16 5V19')
const stopIcon = path('M6 6H18V18H6Z')
btn('previous').innerHTML = path('M18 4L6 12L18 20ZM5 5V19')
btn('next').innerHTML = path('M6 4L18 12L6 20ZM19 5V19')
btn('stop').innerHTML = stopIcon
const cards = [
  [
    '08:10  /  At home',
    'Morning light',
    'A simulated Scan room. Four object labels, with furniture arranged for this tour.',
    ...inventory.map((x) => x.name)
  ],
  [
    '09:20  /  On the move',
    'Walk with me',
    'A clear path past the coffee table, with footsteps paced to the distance traveled.',
    'Room route',
    total.toFixed(1) + ' m'
  ],
  [
    '14:30  /  Bay 07',
    'In the archive',
    'The tape drives behind June store records in sequence. Follow her hand to the reels.',
    'Machine room',
    'Magnetic tape'
  ],
  [
    '18:05  /  Phone simulation',
    'Pick up here',
    'Same session, same browser. This phone view simulates a handoff.',
    '1 conversation',
    '4 turns'
  ]
]
const titles = ['Home', 'Walk', 'Bay 07', 'Mobile']
let saved: number | null = null
function updateSave() {
  try {
    saved = recall(localStorage)
    memory.textContent = saved === null ? 'Save place' : 'Place saved'
    btn('clear').disabled = saved === null
    byId('notice').textContent = saved === null ? 'Saving is off.' : 'Saved here · ' + titles[saved]
  } catch {
    byId('notice').textContent = 'Storage unavailable on this browser.'
  }
}
updateSave()
let index = saved ?? 0
function store(ch: number | null) {
  try {
    if (ch === null) localStorage.removeItem(bookmark)
    else localStorage.setItem(bookmark, String(ch))
    updateSave()
  } catch {
    byId('notice').textContent = 'Storage unavailable on this browser.'
  }
}
function showOptions(open: boolean) {
  memory.setAttribute('aria-expanded', String(open))
  byId('options').hidden = !open
}
memory.onclick = () => showOptions(byId('options').hidden)
btn('save').onclick = () => store(index)
btn('clear').onclick = () => store(null)
document.addEventListener('click', (e) => {
  if (e.target !== memory && !byId('options').contains(e.target as Node)) showOptions(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') showOptions(false)
})
const nav = titles.map((title) => {
  const b = document.createElement('button')
  b.textContent = title
  b.disabled = true
  document.querySelector('nav')!.append(b)
  return b
})
let previousReply = ''
function showCard() {
  const [loc, title, detail, ...tags] = cards[index]
  const recap = byId('recap')
  recap.hidden = index !== 3 || !previousReply
  recap.textContent = recap.hidden ? '' : '“' + previousReply + '”'
  byId('location').textContent = loc
  document.querySelector('h1')!.textContent = title
  byId('detail').textContent = detail
  byId('tags').replaceChildren(
    ...tags.map((text) => {
      const label = document.createElement('span')
      label.textContent = text
      return label
    })
  )
}
async function getReplay() {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) throw Error('Loopback only')
  const response = await fetch('./replay/session.json', { cache: 'no-store', redirect: 'error', credentials: 'omit' })
  const data = await response.json()
  if (data.actor !== 'Jane' || data.route !== 'Qwen4 on beta-max via Hub') throw Error('Unexpected replay identity')
  return parseTurns(data.turns)
}

async function prepare(ctx: AudioContext, turn: Turn, i: number) {
  const decode = async (name: string) => {
    const res = await fetch((replay ? './replay/' : '/assets/') + name, {
      cache: replay ? 'no-store' : 'default',
      redirect: 'error',
      credentials: 'omit'
    })
    if (!res.ok) throw Error('Missing audio')
    return ctx.decodeAudioData(await res.arrayBuffer())
  }
  const [question, answer] = await Promise.all([
    turn.questionAudio ? decode(turn.questionAudio) : undefined,
    decode(turn.answerAudio)
  ])
  const cue = 0.64
  const listen = question?.duration ?? Math.max(i === 1 ? 3.72 : 2.15, turn.question.length / 17)
  const begin = cue + listen + (turn.gapMs ?? 320) / 1000
  const ipa = articulation(answer.getChannelData(0), answer.sampleRate, turn.reply)
  const end = begin + answer.duration
  const duration = Math.max(end + 0.93, i === 1 ? 6.3 : 0)
  return { cue, listen, question, answer, turn, line: { text: turn.reply, start: begin, end, ipa }, duration }
}

async function init() {
  if (live) {
    if (
      replay ||
      location.hostname !== '127.0.0.1' ||
      !document.head.querySelector('meta[name="avatar-live-presenter"][content="enabled"]') ||
      !document.head.querySelector('meta[name="avatar-recognition"][content="private-worker"]') ||
      document.head.querySelector('meta[name="avatar-inference"][content="dedicated"]')
    ) {
      byId('mode').textContent = 'Offline'
      byId('detail').textContent = 'Open the private Hub studio for live conversation.'
      start.hidden = true
      for (const id of ['next', 'previous', 'stop']) btn(id).disabled = true
      root.dataset.phase = 'Offline'
      return
    }
    const { connect } = await import('./live')
    await connect(root, nav, index, (i, previous) => {
      index = i
      previousReply = previous
      root.dataset.chapter = String(i)
      showCard()
      if (saved !== null) store(i)
    })
    return
  }
  if (replay) byId('mode').textContent = 'Qwen4 replay  /  Beta-max'
  const ctx = new AudioContext()
  const [draw, clips] = await Promise.all([
    stage(byId('view')),
    (async () => Promise.all((replay ? await getReplay() : recordings).map((turn, i) => prepare(ctx, turn, i))))()
  ])
  // Upload both sets before enabling playback. The machine room's first
  // draw can otherwise cover the start of the third question on a cold GPU.
  draw(2, 0, clips[2].duration, false, undefined, 0, 0)
  draw(0, 0, clips[0].duration, false, undefined, 0, 0)
  let playing = false,
    begun = false,
    ended = false,
    animation = 0,
    at = 0,
    origin = 0
  let sources: AudioBufferSourceNode[] = []
  let currentWord = ''
  const elapsed = () => (playing ? ctx.currentTime - origin : at)
  function hush() {
    for (const s of sources) {
      s.stop()
      s.disconnect()
    }
    sources = []
  }
  function schedule(buffer: AudioBuffer, t: number) {
    const s = ctx.createBufferSource()
    s.buffer = buffer
    s.connect(ctx.destination)
    const skip = Math.max(0, ctx.currentTime - t)
    if (skip >= buffer.duration) {
      s.disconnect()
      return
    }
    s.start(Math.max(ctx.currentTime, t), skip)
    sources.push(s)
  }
  function controls() {
    toggle.innerHTML = playing ? pauseIcon : playIcon
    toggle.setAttribute('aria-label', playing ? 'Pause' : ended ? 'Replay' : 'Play')
    btn('previous').disabled = index === 0
    btn('next').disabled = index === 3
    btn('stop').disabled = !begun || (!playing && !at)
    root.dataset.phase = ended ? 'ended' : playing ? 'playing' : begun ? 'paused' : 'ready'
  }
  function choose(i: number, run: boolean, offset = 0) {
    hush()
    begun = true
    ended = false
    start.hidden = true
    if (i === 0) previousReply = ''
    index = i
    root.dataset.chapter = String(i)
    showCard()
    nav.forEach((b, k) => b.setAttribute('aria-current', k === i ? 'step' : 'false'))
    if (saved !== null) store(i)
    playing = run
    at = offset
    origin = ctx.currentTime - offset
    if (run) {
      void ctx.resume()
      const clip = clips[i]
      if (clip.question) schedule(clip.question, origin + clip.cue)
      schedule(clip.answer, origin + clip.line.start)
    }
    controls()
  }
  function pause() {
    at = elapsed()
    playing = false
    hush()
    controls()
  }
  toggle.onclick = start.onclick = () => (playing ? pause() : choose(ended ? 0 : index, true, ended ? 0 : at))
  btn('stop').onclick = () => choose(index, false)
  btn('previous').onclick = () => choose(index - 1, true)
  btn('next').onclick = () => choose(index + 1, true)
  nav.forEach((b, k) => {
    b.disabled = false
    b.onclick = () => choose(k, true)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) pause()
  })
  start.textContent = saved === null ? 'Start the day  →' : 'Resume ' + titles[index] + '  →'
  start.disabled = toggle.disabled = false
  controls()
  let previous = performance.now()
  function frame(now: number) {
    if (playing && elapsed() >= clips[index].duration) {
      if (index === 3) {
        pause()
        ended = true
        start.hidden = false
        start.textContent = 'Replay the day  ↻'
        controls()
      } else {
        if (index === 2) previousReply = clips[index].turn.reply
        choose(index + 1, true)
      }
    }
    const t = elapsed()
    const { cue, turn, line, duration, listen } = clips[index]
    const asking = begun && t >= cue && t < line.start
    const speaking = t >= line.start && t < line.end
    const word = asking
      ? caption(turn.question, t - cue, listen)
      : speaking
        ? caption(line.text, t - line.start, line.end - line.start)
        : ''
    if (word !== currentWord) {
      byId('speaker').textContent = asking ? (replay ? 'Visitor' : 'Prompt') : replay ? 'June  /  Jane’s voice' : 'June'
      byId('words').textContent = word
      byId('speech').classList.toggle('visible', Boolean(word))
      currentWord = word
    }
    nav[index].style.setProperty('--progress', clamp(t / duration) * 100 + '%')
    if (playing || !begun || ended) animation += Math.min(0.1, (now - previous) / 1000)
    previous = now
    draw(begun ? index : 0, t, duration, asking, speaking ? line : undefined, t, animation)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
init().catch(() => {
  byId('detail').textContent =
    'This scene needs WebGL 2 and its local media files. Check that the tour is installed and reload.'
  start.textContent = 'Reload'
  start.onclick = () => location.reload()
  start.disabled = false
})
