import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkReplay } from '../scripts/check-android-replay.mjs'

const script = fileURLToPath(new URL('../scripts/check-android-replay.mjs', import.meta.url))
const privateValue = 'private-visitor-data'

// Synthetic two-clock evidence. The disclosure finishes before the first fixture starts.
function replay(offset = 1000000, latencies = [1250, 950]) {
  const audio = at => ({ at, epoch: offset + at, seconds: 0.5, state: 'running', ended: at + 500 })
  const detail = {
    asked: 0, opened: 130, audio: [audio(160)], visits: [], audioJobs: [],
    native: [{ id: 'PocketMic', op: 'start', start: 110, end: 130 }]
  }
  const inputs = latencies.map((_, i) => i + 3)
  const turns = latencies.map((ms, i) => {
    const turn = i + 1
    const end = 2200 + i * 6000
    const voiceEndMs = offset + end
    const input = { play: inputs[i], startMs: voiceEndMs - 1200, voiceEndMs, actualTailMs: voiceEndMs + 15 }
    const event = (type, time) => ({ turn, type, end: time, epoch: offset + time })
    const recognized = { ...event('end', end + 400), text: privateValue, endpointMs: 280,
      queueMs: 5, queuePeakMs: 25, decoderMs: 250, decoderCpuMs: 198, decoderStartMs: 30, decoderOnsetMs: 0,
      finalizeMs: 45, deliveryMs: 8, nativeTailMs: 358 }
    detail.visits.push(event('start', end - 1100), event('confirmed', end - 850), recognized)
    const begin = { id: 'PocketNative', op: 'begin', turn, first: true, question: privateValue,
      start: end + 420, end: end + 600, done: false }
    const spoken = { id: 'PocketNative', op: 'speech', turn: 0, question: 'An answer.',
      start: end + 700, end: end + 800, done: true }
    detail.native.push(begin,
      { id: 'PocketNative', op: 'next', turn, start: end + 600, end: end + 690, done: true }, spoken)
    detail.audioJobs.push({ start: end + 810, end: end + 850, size: 1024 })
    const played = audio(end + ms)
    detail.audio.push(played)
    return { input, played, recognized, begin, spoken, deliveryLag: 15, voiceMs: played.epoch - voiceEndMs,
      sttMs: 400, computeMs: 280, ttsMs: 100, schedulingMs: ms - 800 }
  })
  return { inputs, start: { at: 50 }, tap: 100, detail, outside: [], errors: [], turns }
}

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'replay-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let id = 0
  return data => {
    const file = join(dir, privateValue + id++ + '.json')
    writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data))
    return file
  }
}

test('requires the requested count of distinct trials and all expected turns', t => {
  const save = sandbox(t)
  const a = save(replay())
  const b = save(replay(2000000))
  const run = (...args) => checkReplay(args, () => {})
  assert.equal(run('--trials', '2', a, b), true)
  assert.equal(run('--trials', '2', a, save(replay())), false)
  assert.equal(run('--trials', '2', a), false)
  assert.equal(run('--trials', '1', a, b), false)
  assert.equal(run('--trials', '0'), false)
  assert.equal(run('--trials', '1', '--turns', '1', a), false)
  const single = save(replay(3000000, [950]))
  assert.equal(run('--trials', '1', single), false)
  assert.equal(run('--trials', '1', '--turns', '1', single), true)
  const optionalClock = replay()
  delete optionalClock.turns[0].recognized.decoderCpuMs
  optionalClock.turns[1].recognized.decoderCpuMs = 0
  assert.equal(run('--trials', '1', save(optionalClock)), true)
  const legacy = replay()
  delete legacy.inputs
  delete legacy.detail.audioJobs
  legacy.turns.forEach((v, i) => {
    v.input.play = i + 1
    for (const key of Object.keys(v.recognized)) if (key.endsWith('Ms')) delete v.recognized[key]
  })
  assert.equal(run('--trials', '1', save(legacy)), true)
})

test('uses the last voiced sample and rejects an exact 2 s or a slower follow-up', t => {
  const save = sandbox(t)
  const run = times => checkReplay(['--trials', '1', save(replay(1000000, times))], () => {})
  assert.equal(run([1999.999, 900]), true)
  assert.equal(run([2000, 900]), false)
  assert.equal(run([900, 2001]), false)
  assert.equal(run([900, 2900]), false)
})

test('rejects missing completion evidence, unwanted I/O and inconsistent clocks or answers', t => {
  const save = sandbox(t)
  for (const mutate of [
    x => { delete x.detail }, x => { delete x.outside }, x => { x.detail.asked = 1 },
    x => x.errors.push(privateValue), x => x.outside.push(privateValue),
    x => x.detail.native.push({ id: 'PocketEars', op: 'feed', start: 1, end: 2 }),
    x => x.detail.visits.pop(), x => x.detail.audio.pop(), x => x.turns.pop(),
    x => { delete x.detail.audioJobs[1].end }, x => { delete x.detail.opened },
    x => { x.turns[1].input.play = 1 }, x => { x.turns[0].input.voiceEndMs += 50 },
    x => { x.turns[1].voiceMs = '950' }, x => { x.turns[0].sttMs = null },
    x => { x.turns[0].recognized.decoderCpuMs = -1 }, x => { x.turns[1].recognized.decoderCpuMs = '13' },
    x => { x.turns[0].recognized.queueMs = 53 }, x => { x.detail.native.reverse() },
    x => { x.turns[0].played.ended -= 210 }, x => { x.turns[1].played.state = 'suspended' },
    x => { x.turns[0].played.epoch += 30; x.turns[0].voiceMs += 30 },
    x => { x.turns[0].played = { ...x.turns[0].played, seconds: 0.7 } },
    x => { x.turns[1].begin.question = 'unrelated' }, x => { x.turns[1].spoken.question = 'I’m an AI.' },
    x => { x.detail.native[2].done = false }, x => { x.detail.native.pop() }
  ]) {
    const trial = replay()
    mutate(trial)
    assert.equal(checkReplay(['--trials', '1', save(trial)], () => {}), false, String(mutate))
  }
})

test('CLI uses an error exit without leaking paths, recorded strings, hosts or JSON errors', t => {
  const save = sandbox(t)
  const bad = replay()
  bad.errors.push(privateValue)
  const args = [save(replay()), save(bad), save('{"text":"' + privateValue), privateValue + '-missing']
  const run = files => spawnSync(process.execPath, [script, '--trials', String(files.length), ...files], { encoding: 'utf8' })
  const passing = run(args.slice(0, 1))
  assert.equal(passing.status, 0)
  assert.match(passing.stdout, /1250 \/ 950 ms/)
  const failed = run(args)
  assert.equal(failed.status, 1)
  assert.match(failed.stdout, /Trial 4 FAIL/)
  for (const result of [passing, failed]) {
    assert.equal((result.stdout + result.stderr).includes(privateValue), false)
  }
})

const load = (ready = 1000000, end = 1010000) =>
  `ready 5087 ${ready}\nelapsedMs=${end - ready} cpuMs=${2 * (end - ready)} equivalentCores=2.000 endMs=${end}\n`
const stress = (file, log) => writeFileSync(join(dirname(file), 'stress.log'), log)

test('load is opt-in and must span every input through its scheduled answer', t => {
  const save = sandbox(t)
  const file = save(replay())
  const check = (cores = '2', path = file) =>
    checkReplay(['--trials', '1', '--turns', '2', '--min-load-cores', cores, path], () => {})
  assert.equal(checkReplay(['--trials', '1', file], () => {}), true)
  assert.equal(check(), false)
  stress(file, load(1001000, 1009150).replaceAll('\n', '\r\n'))
  assert.equal(check(), true)
  for (const minimum of ['2.001', '0', '-1', 'NaN', '', '3.1', '1e-3']) assert.equal(check(minimum), false)
  stress(file, load(1001001))
  assert.equal(check(), false)
  stress(file, load(1000000, 1009149))
  assert.equal(check(), false)
  stress(file, load())
  assert.equal(check('1', save(replay(1000000, [2000, 900]))), false)
  assert.equal(checkReplay(['--trials', '2', '--min-load-cores', '1.5', file, save(replay(1000010))], () => {}), false)
  const next = sandbox(t)(replay(2000000))
  stress(next, load(2000000, 2010000))
  assert.equal(checkReplay(['--trials', '2', '--min-load-cores', '1.5', file, next], () => {}), true)
})

test('rejects incomplete, inconsistent and mixed load logs without revealing their contents', t => {
  const file = sandbox(t)(replay())
  const log = load()
  const messages = []
  const check = () => checkReplay(['--trials', '1', '--min-load-cores', '1', file], s => messages.push(s))
  for (const malformed of [
    '', '1'.repeat(300), log.split('\n')[0], log.split('\n')[1], log.slice(0, -1), log.slice(0, -6), log + log, log + privateValue,
    log.replace('5087', '0'), log.replace('10000 ', '0 '), log.replace('20000', '0'),
    log.replace('2.000', '2.010'), log.replace('2.000', 'NaN'), log.replace('1010000', '1011000'),
    log.replace('20000', '30010').replace('2.000', '3.001'), log.replace('1010000', '9007199254740992')
  ]) {
    stress(file, malformed)
    assert.equal(check(), false)
  }
  // Fractional occupancy from a complete run, with synthetic guest clock bounds.
  stress(file, 'ready 5087 1000000\nelapsedMs=65695 cpuMs=87823 equivalentCores=1.337 endMs=1065696\n')
  assert.equal(check(), true)
  stress(file, log.replace('20000', '19999'))
  assert.equal(check(), true)
  assert.match(messages.at(-1), /PASS.*load 2\.000 cores/)
  assert.equal(messages.some(s => s.includes(privateValue)), false)
})

test('recorded replay binds the movie and capture clock to every input and full answer', t => {
  const file = sandbox(t)(replay())
  const movie = 'A-guest.mp4'
  const track = join(dirname(file), movie)
  const body = Buffer.from('private synthetic movie checksum fixture')
  const sha256 = createHash('sha256').update(body).digest('hex')
  const events = [[0.16, 0.66], [1, 2.3], [3.45, 3.95], [7, 8.3], [9.15, 9.65]]
    .map(([start, end]) => ({ start, end }))
  const guest = { recorder: 'guest', firstMs: 1000000, sourceFrames: 300, sourceDuration: 10,
    longestFrameGap: 0.25, maxTimestampError: 0.001, audioCorrelation: 0.999,
    start: 0, end: 9.9, events, movie, sha256 }
  const host = { ...guest, recorder: 'host', startCallHalfWidthMs: 60, stopDeltaMs: -123 }
  const output = []
  const run = (meta, mode = 'guest', args = []) => {
    if (meta) writeFileSync(join(dirname(file), 'alignment.json'), JSON.stringify(meta))
    return checkReplay(['--trials', '1', ...args, '--recorded', mode, file], line => output.push(line))
  }
  assert.equal(run(null), false)
  assert.equal(run(guest), false)
  writeFileSync(track, body)
  assert.equal(run(guest), true)
  assert.equal(run(guest, 'guest', ['--min-load-cores', '1']), false)
  stress(file, load())
  assert.equal(run(guest, 'guest', ['--min-load-cores', '1']), true)
  assert.equal(run(guest, 'host'), false)
  assert.equal(run(guest, 'unknown'), false)
  assert.equal(run(host, 'host'), true)
  assert.equal(run({ ...host, startCallHalfWidthMs: 175 }, 'host'), false)
  assert.equal(run({ ...host, stopDeltaMs: -600 }, 'host'), false)
  for (const fault of [
    { firstMs: 1000010 }, { sourceFrames: 1 }, { longestFrameGap: 0.501 }, { maxTimestampError: 0.045 },
    { start: 0.2 }, { end: 9.5 }, { events: events.slice(1) }, { audioCorrelation: 0.98 },
    { sourceDuration: 9 }, { movie: '../private.mp4' }, { sha256: '' },
    { events: events.map((e, i) => i === 2 ? { ...e, start: e.start + 0.01 } : e) }
  ]) assert.equal(run({ ...guest, ...fault }), false)
  writeFileSync(track, 'different bytes')
  assert.equal(run(guest), false)
  assert.equal(output.some(line => line.includes(privateValue) || line.includes(movie)), false)
})
