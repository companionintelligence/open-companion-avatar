// Validate private Pocket QA replay results. Never print paths, exception messages or captured strings.
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const limit = 2000
const number = n => Number.isFinite(n) && n >= 0
const epoch = n => number(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER
const equal = (a, b) => number(a) && number(b) && Math.abs(a - b) <= 0.001
const empty = list => Array.isArray(list) && !list.length
const text = value => typeof value === 'string' && value.trim().length > 0
const integer = value => Number.isSafeInteger(value) && value > 0
const ordered = (items, key) => items.every((item, i) => !i || item[key] >= items[i - 1][key])
const durations = ['endpointMs', 'queueMs', 'queuePeakMs', 'decoderMs', 'decoderStartMs',
  'decoderOnsetMs', 'finalizeMs', 'deliveryMs', 'nativeTailMs']
const notice = /\bi(?:['’]m| am) an ai\b/i

class Invalid extends Error {}
function requireCheck(ok, reason) {
  if (!ok) throw new Invalid(reason)
}

// The harness records Date.now() and performance.now() separately. Allow a little
// scheduling jitter, but never subtract the tolerance from the latency budget.
function validateTrial(trial, turns, seen) {
  const { detail, outside, errors, inputs = [1, 2] } = trial
  requireCheck(Array.isArray(trial.turns) && trial.turns.length === turns &&
    Array.isArray(inputs) && inputs.length === turns, 'incomplete or unexpected turn count')
  requireCheck(empty(outside) && empty(errors) && detail?.asked === 0, 'external I/O, browser capture, page error or missing audit')
  const { native, audio, visits, opened } = detail
  requireCheck(Array.isArray(native) && Array.isArray(audio) && Array.isArray(visits), 'missing event trace')
  const allowed = {
    PocketMic: ['prepare', 'start', 'stop'],
    PocketNative: ['warm', 'begin', 'next', 'speech', 'reset', 'close']
  }
  for (const call of native) {
    requireCheck(Object.hasOwn(allowed, call?.id) && allowed[call.id].includes(call.op), 'legacy or unexpected native I/O')
    requireCheck(number(call.start) && number(call.end) && call.end >= call.start, 'incomplete native call')
  }
  requireCheck(ordered(native, 'start') && ordered(visits, 'end') && ordered(audio, 'at'), 'out-of-order trace')
  const starts = native.filter(c => c.id === 'PocketMic' && c.op === 'start')
  requireCheck(starts.length === 1 && number(trial.start?.at) && number(trial.tap) &&
    trial.start.at <= trial.tap && trial.tap <= starts[0].start && equal(starts[0].end, opened), 'invalid microphone startup')
  const begins = native.filter(c => c.op === 'begin')
  requireCheck(begins.length === turns && audio.length > turns, 'missing disclosure or answer trace')
  const offset = audio[0].epoch - audio[0].at
  const aligned = (wall, page) => epoch(wall) && number(page) && Math.abs(wall - page - offset) <= 5
  for (const clip of audio) {
    requireCheck(aligned(clip.epoch, clip.at) && clip.state === 'running' &&
      number(clip.seconds) && clip.seconds >= 0.16 && number(clip.ended) && clip.ended > clip.at &&
      clip.ended - clip.at >= clip.seconds * 1000 - 180, 'interrupted playback or clock mismatch')
  }
  requireCheck(visits.every(v => aligned(v.epoch, v.end)), 'speech event clock mismatch')
  if (detail.audioJobs !== undefined) {
    requireCheck(Array.isArray(detail.audioJobs) && detail.audioJobs.every(job =>
      number(job.start) && number(job.end) && job.end >= job.start && integer(job.size)), 'incomplete audio worker job')
  }

  let cursor = 0
  let previousEnd = audio[0].ended
  const times = trial.turns.map((row, index) => {
    const { input, recognized, begin, spoken, played } = row
    const n = index + 1
    const check = (ok, reason) => requireCheck(ok, `turn ${n} ${reason}`)
    check(integer(inputs[index]) && inputs[index] <= 8 && input?.play === inputs[index] &&
      [input.startMs, input.voiceEndMs, input.actualTailMs].every(integer) &&
      input.startMs > previousEnd + offset && input.startMs < input.voiceEndMs &&
      input.voiceEndMs <= input.actualTailMs && input.actualTailMs <= recognized?.epoch, 'invalid input timing or order')
    check(!seen.has(input.startMs), 'repeated input evidence')
    seen.add(input.startMs)

    const first = visits[cursor++]
    const confirmed = visits[cursor]?.type === 'confirmed' ? visits[cursor++] : null
    check(first?.type === 'start' && first.turn === n && first.epoch >= input.startMs && first.end >= opened &&
      (!confirmed || (confirmed.turn === n && confirmed.end >= first.end && confirmed.end <= recognized.end)) &&
      recognized.type === 'end' && recognized.turn === n && recognized.end >= first.end &&
      isDeepStrictEqual(visits[cursor++], recognized) && text(recognized.text), 'missing or mismatched recognition')
    const cpu = recognized.decoderCpuMs
    if (cpu !== undefined || durations.some(key => Object.hasOwn(recognized, key))) {
      check((cpu === undefined || (Number.isSafeInteger(cpu) && cpu >= 0)) &&
        durations.every(key => Number.isSafeInteger(recognized[key]) && recognized[key] >= 0) &&
        recognized.queuePeakMs >= recognized.queueMs && recognized.decoderOnsetMs <= recognized.decoderStartMs &&
        recognized.nativeTailMs >= recognized.deliveryMs && recognized.endpointMs % 20 === 0,
        'incomplete or inconsistent decoder timings')
    }
    check(isDeepStrictEqual(begins[index], begin) && begin.turn === n && begin.first === true &&
      begin.question === recognized.text && begin.start >= recognized.end, 'missing matched generation')
    const generation = native.filter(c => (c.op === 'begin' || c.op === 'next') && c.turn === n)
    check(generation.at(-1)?.done === true &&
      generation.slice(0, -1).every(c => c.done === false), 'unfinished generation')
    const reply = native.find(c => c.op === 'speech' && c.start >= begin.start)
    check(reply && isDeepStrictEqual(reply, spoken) && spoken.done === true && text(spoken.question) &&
      !notice.test(spoken.question) && spoken.start >= begin.end &&
      played && isDeepStrictEqual(audio.find(a => a.at >= spoken.end), played) &&
      !native.some(c => c.op === 'speech' && c.start > spoken.start && c.start < played.at),
      'missing or ambiguous first answer')
    const elapsed = played.epoch - input.voiceEndMs
    check(elapsed > 0 && row.voiceMs === elapsed &&
      equal(row.deliveryLag, input.actualTailMs - input.voiceEndMs) &&
      row.sttMs > 0 && equal(row.sttMs, recognized.epoch - input.voiceEndMs) &&
      equal(row.computeMs, spoken.start - begin.start) && equal(row.ttsMs, spoken.end - spoken.start) &&
      equal(row.schedulingMs, played.at - spoken.end), 'inconsistent timing')
    previousEnd = played.ended
    return elapsed
  })
  requireCheck(cursor === visits.length, 'extra speech events')
  return times
}

// The standalone emulator helper reports guest epoch bounds and aggregate worker
// CPU. A partial log or a nominal duty cycle cannot establish observed load.
function validateLoad(file, turns, seen, minimum) {
  let log
  try {
    const path = join(dirname(file), 'stress.log')
    const stat = statSync(path)
    if (stat.isFile() && stat.size <= 256) log = readFileSync(path, 'utf8')
  } catch {
    throw new Invalid('missing or unreadable load evidence')
  }
  const match = log && /^ready ([1-9]\d*) ([1-9]\d*)\r?\nelapsedMs=([1-9]\d*) cpuMs=([1-9]\d*) equivalentCores=([0-3]\.\d{3}) endMs=([1-9]\d*)\r?\n$/.exec(log)
  requireCheck(match, 'incomplete or malformed load evidence')
  const [pid, ready, elapsed, cpu, cores, end] = match.slice(1).map(Number)
  requireCheck([pid, ready, elapsed, cpu, end].every(integer) && end > ready &&
    elapsed <= 131000 && Math.abs(end - ready - elapsed) <= 250, 'inconsistent load clocks')
  // The helper truncates both millisecond counters and rounds the ratio to 3 decimals.
  requireCheck(cores > 0 && cores <= 3 && cpu / (elapsed + 1) <= cores + 0.0005 &&
    (cpu + 1) / elapsed >= cores - 0.0005, 'inconsistent load CPU evidence')
  requireCheck(!seen.has(ready), 'repeated load evidence')
  seen.add(ready)
  requireCheck(turns.every(({ input, played }) => ready <= input.startMs && played.epoch <= end),
    'load does not cover every turn')
  requireCheck(cores >= minimum, `load below minimum (${cores.toFixed(3)} cores)`)
  return `  load ${cores.toFixed(3)} cores`
}

// The private capture harness extracts frame and cue times before it renders overlays.
// Check that timing against this run, including the disclosure and final playback.
// The file digest identifies the reviewed mix; this does not decode its pixels.
function validateCapture(file, trial, recorder) {
  const base = dirname(file)
  const meta = join(base, 'alignment.json')
  const stat = lstatSync(meta)
  requireCheck(stat.isFile() && stat.size <= 256 * 1024, 'invalid capture metadata')
  const a = JSON.parse(readFileSync(meta, 'utf8'))
  const { firstMs, sourceFrames, sourceDuration, longestFrameGap, start, end, events } = a
  const { audio } = trial.detail
  requireCheck(a.recorder === recorder && epoch(firstMs) && integer(sourceFrames) &&
    number(sourceDuration) && number(start) && number(end) && start < end && end <= sourceDuration,
    'invalid recording interval or backend')
  requireCheck(number(longestFrameGap) && longestFrameGap > 0 && longestFrameGap <= 0.5 &&
    (sourceFrames - 1) * longestFrameGap + 0.001 >= sourceDuration, 'stalled or missing video frames')
  if (recorder === 'host') {
    requireCheck(number(a.startCallHalfWidthMs) && a.startCallHalfWidthMs < 175 &&
      Number.isFinite(a.stopDeltaMs) && Math.abs(a.stopDeltaMs) < 600, 'uncertain emulator recording clock')
  } else {
    requireCheck(number(a.maxTimestampError) && a.maxTimestampError < 0.045, 'inconsistent guest video clock')
  }
  requireCheck(number(a.audioCorrelation) && a.audioCorrelation > 0.98 && a.audioCorrelation <= 1 &&
    Array.isArray(events) && events.length === trial.turns.length * 2 + 1 &&
    audio.length === trial.turns.length + 1, 'missing or ambiguous recorded audio')
  let previous = 0
  for (const [index, cue] of events.entries()) {
    requireCheck(number(cue.start) && number(cue.end) && cue.start >= previous &&
      cue.end > cue.start && cue.end <= end - start, 'overlapping or clipped recording')
    previous = cue.end
    const onset = firstMs + (start + cue.start) * 1000
    const stop = firstMs + (start + cue.end) * 1000
    if (index % 2) {
      const { input } = trial.turns[(index - 1) / 2]
      requireCheck(Math.abs(onset - input.startMs) < 1 && input.voiceEndMs <= stop, 'unmatched recorded input')
    } else {
      const clip = audio[index / 2]
      requireCheck(clip.epoch >= onset - 1 && clip.epoch < stop && equal(clip.seconds, cue.end - cue.start),
        'unmatched recorded speech')
    }
  }
  requireCheck(text(a.movie) && /^[a-z0-9_-]+\.mp4$/i.test(a.movie), 'invalid recording filename')
  const movie = join(base, a.movie)
  const video = lstatSync(movie)
  requireCheck(video.isFile() && video.size > 0 && video.size <= 64 * 1024 * 1024 &&
    createHash('sha256').update(readFileSync(movie)).digest('hex') === a.sha256, 'changed or missing recording')
  return `  ${recorder} recording`
}

export function checkReplay(args, report = console.log) {
  const [flag, count, ...files] = args
  const turns = files[0] === '--turns' ? files.splice(0, 2)[1] : '2'
  const loaded = files[0] === '--min-load-cores'
  const minimum = loaded ? files.splice(0, 2)[1] : null
  const recorded = files[0] === '--recorded'
  const recorder = recorded ? files.splice(0, 2)[1] : null
  if (flag !== '--trials' || (recorded && !['guest', 'host'].includes(recorder)) ||
      ![count, turns].every(s => /^[1-9]\d*$/.test(s) && integer(Number(s))) ||
      (loaded && (!/^[0-3](?:\.\d{1,3})?$/.test(minimum) || !(minimum > 0 && minimum <= 3))) ||
      files.length !== Number(count)) {
    report('Expected --trials T [--turns N] [--min-load-cores C] [--recorded guest|host] and exactly T stream.json files')
    return false
  }
  const seen = new Set()
  const loads = new Set()
  let pass = true
  for (const [i, file] of files.entries()) {
    try {
      const trial = JSON.parse(readFileSync(file, 'utf8'))
      const times = validateTrial(trial, Number(turns), seen)
      const load = loaded ? validateLoad(file, trial.turns, loads, Number(minimum)) : ''
      const capture = recorded ? validateCapture(file, trial, recorder) : ''
      const failed = times.some(ms => ms >= limit)
      if (failed) pass = false
      report(`Trial ${i + 1} ${failed ? 'FAIL' : 'PASS'}  ${times.map(ms => Math.floor(ms * 1000) / 1000).join(' / ')} ms${load}${capture}`)
    } catch (error) {
      pass = false
      report(`Trial ${i + 1} FAIL  ${error instanceof Invalid ? error.message : 'unreadable or malformed evidence'}`)
    }
  }
  return pass
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!checkReplay(process.argv.slice(2))) process.exitCode = 1
}
