import { FrameProcessor, Message } from '@ricky0123/vad-web'
import { describe, expect, it } from 'vitest'
import { createAdaptiveEndpoint, handsFreeTiming } from './adaptiveEndpoint'

// Use vad-web's actual v5 frame buffer and endpoint counter with deterministic
// scores. This measures the configured silence window, not inference time.
function detector(offline = false) {
  const clips: Float32Array[] = []
  let score = 0
  let misfires = 0
  let interrupts = 0
  const processor = new FrameProcessor(
    async () => ({ isSpeech: score, notSpeech: 1 - score }),
    () => {},
    {
      ...handsFreeTiming,
      positiveSpeechThreshold: 0.8,
      negativeSpeechThreshold: 0.25,
      submitUserSpeechOnPause: false
    },
    32
  )
  const endpoint = createAdaptiveEndpoint(0.8, processor.setOptions, () => offline)
  processor.resume()
  async function feed(count: number, confidence: number, amplitude: number) {
    score = confidence
    for (let n = 0; n < count; n++) {
      await processor.process(new Float32Array(512).fill(amplitude), (event) => {
        if (event.msg === Message.FrameProcessed) endpoint.frame(event.probs.isSpeech, event.frame)
        if (event.msg === Message.SpeechRealStart && !endpoint.shortWord) interrupts++
        if (event.msg === Message.SpeechEnd) {
          endpoint.reset()
          clips.push(event.audio)
        }
        if (event.msg === Message.VADMisfire) {
          endpoint.reset()
          misfires++
        }
      })
    }
  }
  return {
    clips,
    feed,
    misfires: () => misfires,
    interrupts: () => interrupts,
    speech: (n = 24) => feed(n, 0.95, 0.1),
    quiet: (n: number) => feed(n, 0.01, 0.001)
  }
}

describe('hands-free Silero v5 timing', () => {
  it('keeps exactly eight preceding frames and closes a clear tail at 480 ms', async () => {
    const { clips, speech, quiet, feed } = detector()
    await feed(4, 0, 0) // older ambient audio is dropped
    await quiet(8)
    await speech()
    await quiet(14)
    expect(clips).toHaveLength(0)
    await quiet(1)
    expect(clips).toHaveLength(1)
    expect(clips[0]).toHaveLength((8 + 24 + 15) * 512)
    expect(clips[0][0]).toBeCloseTo(0.001)
    expect(clips[0][8 * 512]).toBeCloseTo(0.1)
  })

  it('keeps clauses together across pauses and forgets tempo after each turn', async () => {
    const { clips, speech, quiet } = detector()
    await speech()
    await quiet(10)
    await speech()
    await quiet(20)
    expect(clips).toHaveLength(0)
    await speech()
    await quiet(24)
    expect(clips).toHaveLength(1)
    await speech()
    await quiet(15)
    expect(clips).toHaveLength(2)
  })

  it.each([
    { confidence: 0.02, amplitude: 0.06, reason: 'loud background' },
    { confidence: 0.18, amplitude: 0.001, reason: 'ambiguous tail' }
  ])('restores the full 768 ms window for $reason after a quick turn', async ({ confidence, amplitude }) => {
    const { clips, speech, quiet, feed } = detector()
    await speech()
    await quiet(15)
    expect(clips).toHaveLength(1)
    await speech()
    await feed(23, confidence, amplitude)
    expect(clips).toHaveLength(1)
    await feed(1, confidence, amplitude)
    expect(clips).toHaveLength(2)
  })

  it('keeps a clipped “Stop” for transcription without prematurely interrupting the guide', async () => {
    const { clips, interrupts, feed, quiet, speech } = detector()
    // Rounded v5 probabilities from a locally synthesized monosyllable.
    for (const score of [0.78, 0.93, 0.88, 0.92, 0.88, 0.78, 0.45, 0.17, 0.10, 0.55, 0.13]) {
      await feed(1, score, 0.1)
    }
    await quiet(24)
    expect(clips).toHaveLength(1)
    expect(interrupts()).toBe(0)
    await speech()
    expect(interrupts()).toBe(1)
  })

  it('drops isolated peaks and short bursts with no surrounding speech evidence', async () => {
    const { clips, interrupts, speech, quiet, feed } = detector()
    await speech(4)
    await quiet(24)
    await feed(8, 0.81, 0.1)
    await quiet(24)
    expect(clips).toHaveLength(0)
    expect(interrupts()).toBe(0)
  })

  it('rejects an isolated noise and gives short words the longer pause', async () => {
    const { clips, misfires, speech, quiet } = detector()
    await speech(3)
    await quiet(24)
    expect(misfires()).toBe(1)
    expect(clips).toHaveLength(0)
    await speech(10)
    await quiet(23)
    expect(clips).toHaveLength(0)
    await quiet(1)
    expect(clips).toHaveLength(1)
  })
})

it('finalizes sustained Android Pocket speech at a clear 320 ms tail, retaining ordinary pause protection', async () => {
  const { clips, speech, quiet } = detector(true)
  await speech()
  await quiet(9)
  expect(clips).toHaveLength(0)
  await quiet(1)
  expect(clips).toHaveLength(1)
  await speech()
  await quiet(7)
  await speech()
  await quiet(18)
  expect(clips).toHaveLength(1)
  await quiet(6)
  expect(clips).toHaveLength(2)
})
