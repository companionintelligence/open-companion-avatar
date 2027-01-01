import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const src = join(process.cwd(), 'apps/vision-pro/src')
/** What the page is made of, without the comments. */
const code = Object.fromEntries(
  readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => [name, readFileSync(join(src, name), 'utf8').replace(/\/\*[^]*?\*\/|(?<!:)\/\/.*/g, '')])
)

/**
 * WebSpatial makes a layer of its own of every element that asks for one (`enable-xr`, `enableXr`, `__enableXr__`),
 * exactly as large as the element. The panels of this page are placed by `position`, so the elements around them have no
 * height: a layer made of one shows nothing, and the numbers to call were once lost that way (App.tsx says more).
 */
it('lifts no panel out of the page', () => {
  expect(Object.keys(code)).toContain('App.tsx')
  for (const [name, text] of Object.entries(code)) expect(text, name).not.toMatch(/enable-?xr/i)
})

it('says why the microphone went off again', () => {
  const app = code['App.tsx']
  expect(app).toContain('onMicUnavailable: (error) => stopListeningBecause(microphoneProblem(error))')
  expect(app).toContain('onSpeechRecognitionDenied: stopListeningBecause')
  expect(app).toContain("onTranscriptionFailed: () => setMicProblem('unheard')")
  expect(app).toMatch(/<MicrophoneNotice problem=\{micProblem\}/)
  // Until the person speaks again or types, not until any message arrives.
  expect(app).toContain("onNextInput: () => setMicProblem((problem) => (problem === 'unheard' ? null : problem))")
  expect(app).not.toContain('agent.state.messages.length]')
})

it('leaves the microphone off where nothing can turn speech into text', () => {
  expect(code['App.tsx']).toMatch(/if \(!canTranscribe\(sttSettings\.remote\)\) \{\s*stopListeningBecause\('unsupported'\)\s*return/)
})

it('has the message box above the control bar, and the numbers to call above a report', () => {
  const app = code['App.tsx']
  // globals.css moves the box by these two.
  expect(app).toContain('viewport-container')
  expect(app).toMatch(/controlsOpen \? ' controls-open' : ''/)
  // Both sheets are on one level, where the later one covers the other.
  expect(app.indexOf('<ReportSheet')).toBeGreaterThan(0)
  expect(app.indexOf('<SafetySheet')).toBeGreaterThan(app.indexOf('<ReportSheet'))
})
