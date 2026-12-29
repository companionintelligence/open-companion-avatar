import { PresenterSession, type State } from '../presenter/session'
import type { Line } from '../live/stage.mjs'
import { stage } from './stage'
import { command, liveMouth } from './cues'
import { caption, clamp } from './story'

const $ = (id: string) => document.getElementById(id)!
const button = (id: string) => $(id) as HTMLButtonElement
const icon = (d: string) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>'
const mic = icon('M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6')
const send = icon('M12 21V3M4 11l8-8 8 8')
const stop = icon('M6 6H18V18H6Z')
const pause = icon('M8 5V19M16 5V19')
const play = icon('M6 4L20 12 6 20Z')

export async function connect(
  root: HTMLElement,
  nav: HTMLButtonElement[],
  initialChapter: number,
  show: (chapter: number, previous: string) => void
) {
  const action = button('toggle'),
    secondary = button('stop'),
    xr = button('xr'),
    drive = button('drive')
  const reconnect = button('start')
  const status = $('speech'),
    words = $('words'),
    speaker = $('speaker')
  const mode = $('mode')
  let state: State = { phase: 'Connecting', caption: '', error: '', video: false, idle: false }
  let chapter = initialChapter,
    advance = false,
    begun = false,
    paused = false,
    aborted = false
  let previous = '',
    delivered = '',
    question = ''
  let anim = 0,
    elapsed = 0,
    last = performance.now()
  let draw: Awaited<ReturnType<typeof stage>> | undefined
  let line: Line | undefined
  let rolling = true
  let disposed = false
  let interaction = ''
  function driveState(on: boolean) {
    rolling = on
    draw?.setDrive(on)
    drive.textContent = on ? 'Pause tape drive' : 'Start tape drive'
    root.dataset.drive = on ? 'running' : 'stopped'
  }
  function visit(i: number) {
    elapsed = 0
    chapter = i
    advance = false
    begun = true
    reconnect.hidden = true
    drive.hidden = i !== 2
    show(i, previous)
    nav.forEach((b, j) => {
      b.setAttribute('aria-current', i === j ? 'step' : 'false')
      b.style.setProperty('--progress', '0%')
    })
  }
  function tell(name: string, value: string) {
    if (speaker.textContent !== name) speaker.textContent = name
    if (words.textContent !== value) words.textContent = value
    status.classList.toggle('visible', Boolean(value))
  }
  function controls() {
    const { phase } = state
    const ready = phase === 'Ready'
    const listening = phase === 'Listening'
    const speaking = phase === 'Speaking'
    const loading = phase === 'Opening mic'
    const canStop = speaking || phase === 'Thinking'
    root.dataset.phase = phase
    root.dataset.paused = String(paused)
    mode.textContent = 'Qwen4  /  ' + (paused ? 'Paused' : phase)
    const label = ready ? 'Ask a question' : listening ? 'Send question' : canStop ? 'Interrupt' : phase
    action.innerHTML = (ready ? mic : listening ? send : canStop ? stop : '') + '<span>' + label + '</span>'
    action.setAttribute('aria-label', label)
    action.disabled = !(ready || listening || canStop)
    secondary.hidden = !(listening || loading || speaking)
    secondary.disabled = secondary.hidden
    secondary.innerHTML = speaking ? (paused ? play : pause) : icon('M6 6l12 12M18 6L6 18')
    secondary.setAttribute('aria-label', speaking ? (paused ? 'Resume' : 'Pause') : 'Discard')
    secondary.title = secondary.getAttribute('aria-label')!
    for (const b of nav) b.disabled = !ready
    if (phase === 'Offline') {
      reconnect.hidden = false
      reconnect.textContent = 'Reconnect'
      reconnect.disabled = false
      reconnect.onclick = () => location.reload()
    }
  }
  function change(next: State) {
    const before = state.phase
    state = next
    const { phase } = next
    if (phase === 'Listening' && before !== phase) {
      if (!begun || advance) visit(advance ? Math.min(3, chapter + 1) : chapter)
      aborted = false
      question = delivered = interaction = ''
      tell('Visitor', 'Listening…')
    }
    if (phase === 'Thinking') {
      if (next.caption && next.caption !== question) {
        question = next.caption
        const op = command(question, chapter)
        if (op === 'archive') visit(2)
        if (op === 'walk') visit(1)
        if (op === 'pause' || op === 'start') driveState(op === 'start')
        if (op) interaction = op
      }
      tell(question ? 'Visitor' : 'June', question || 'Thinking…')
    }
    if (phase === 'Speaking') {
      if (next.caption) delivered += (delivered ? ' ' : '') + next.caption
      tell('June  /  AI voice', next.caption)
    }
    if (phase === 'Ready') {
      if (before === 'Speaking' && !aborted) {
        if (chapter === 2) previous = delivered
        advance = true
      }
      tell('June', '')
    }
    if (next.error) tell('Studio', next.error)
    controls()
  }
  const session = new PresenterSession('jane', document.createElement('canvas'), change, undefined, true)
  const speech = session.speech().actions
  const audio = speech.getCurrentSpeechInfo().audioContext
  root.classList.add('presenter')
  Object.assign(root.dataset, {
    avatar: 'rocketbox-f07',
    priority: 'voice',
    renderer: 'gaussian',
    stage: 'loading',
    xr: 'window'
  })
  button('next').hidden = button('previous').hidden = true
  reconnect.hidden = true
  $('consent').hidden = false
  function interrupt() {
    aborted = true
    if (paused) {
      paused = false
      void audio.resume()
    }
    if (state.phase === 'Opening mic' || state.phase === 'Listening') session.discard()
    else session.interrupt()
  }
  function ask() {
    if (state.phase === 'Ready') void session.listen()
    else if (state.phase === 'Listening') session.sendMic()
    else interrupt()
  }
  action.onclick = ask
  function togglePause() {
    if (state.phase !== 'Speaking') return interrupt()
    paused = !paused
    const transport = paused ? audio.suspend() : audio.resume()
    void transport.catch(() => {
      if (!disposed) interrupt()
    })
    controls()
  }
  secondary.onclick = togglePause
  drive.onclick = () => driveState(!rolling)
  nav.forEach(
    (b, i) =>
      (b.onclick = () => {
        visit(i)
        tell('June', '')
      })
  )
  driveState(true)
  if (initialChapter) visit(initialChapter)
  controls()
  const teardown = () => {
    disposed = true
    session.close()
    draw?.renderer.setAnimationLoop(null)
    void draw?.renderer.xr.getSession()?.end()
  }
  window.addEventListener('pagehide', teardown, { once: true })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !disposed) interrupt()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !disposed) interrupt()
  })
  try {
    draw = await stage($('view'))
  } catch {
    teardown()
    action.disabled = secondary.disabled = true
    root.dataset.phase = 'Offline'
    mode.textContent = 'Offline'
    throw Error('Scene unavailable')
  }
  if (disposed) return
  draw.setDrive(rolling)
  draw(2, 0, 10, false, undefined, 0, 0)
  draw(0, 0, 10, false, undefined, 0, 0)
  root.dataset.stage = 'ready'
  const { renderer } = draw
  if (navigator.xr) {
    renderer.xr.enabled = true
    renderer.xr.setReferenceSpaceType('local-floor')
    void navigator.xr
      .isSessionSupported('immersive-vr')
      .then((ok) => {
        xr.hidden = !ok
      })
      .catch(() => {})
    xr.onclick = async () => {
      xr.disabled = true
      try {
        const active = renderer.xr.getSession()
        if (active) return await active.end()
        const headset = await navigator.xr!.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] })
        try {
          await renderer.xr.setSession(headset)
          headset.addEventListener('select', ask)
          headset.addEventListener('squeeze', togglePause)
          headset.addEventListener(
            'end',
            () => {
              root.dataset.xr = 'window'
              xr.textContent = 'Enter XR'
              if (!disposed) interrupt()
            },
            { once: true }
          )
          root.dataset.xr = 'immersive'
          xr.textContent = 'Exit XR'
        } catch {
          await headset.end()
          throw Error()
        }
      } catch {
        tell('Studio', 'Unable to open XR. You can keep talking here.')
      } finally {
        xr.disabled = false
      }
    }
  }
  renderer.setAnimationLoop((now) => {
    if (!draw || disposed) return
    if (!paused) {
      const dt = Math.max(0, now - last) / 1000
      anim += Math.min(0.1, dt)
      if (begun) elapsed += dt
    }
    last = now
    const current = speech.getCurrentSpeechInfo()
    if (current.text && current.startTime !== line?.start) {
      const timings = speech.getSpeechTimings()
      line = {
        start: current.startTime,
        end: current.startTime + current.duration,
        text: current.text,
        ipa: timings ? liveMouth(timings) : []
      }
    } else if (!current.text) line = undefined
    if (line) tell('June  /  AI voice', caption(line.text, audio.currentTime - line.start, line.end - line.start))
    if (begun) nav[chapter].style.setProperty('--progress', (advance ? 100 : clamp(elapsed / 10) * 100) + '%')
    const listening = state.phase === 'Listening' || state.phase === 'Thinking'
    if (renderer.xr.isPresenting)
      draw.repaint(
        chapter,
        document.querySelector('h1')!.textContent || 'June Comes Home',
        words.textContent || (interaction === 'pause' ? 'Tape drive paused.' : $('detail').textContent || ''),
        paused ? 'Paused' : state.phase
      )
    draw(chapter, elapsed, 10, listening, line, audio.currentTime, anim)
  })
}
