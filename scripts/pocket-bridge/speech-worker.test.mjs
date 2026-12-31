import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { resolve } from 'node:path'
import { macSpeechWorker } from './speech-worker.mjs'

const executable = resolve('operator-supplied-speech')
const sample = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0])

function fixture(timeout = 2000) {
  const launched = []
  const worker = macSpeechWorker(
    executable,
    (path, args) => {
      assert.equal(path, executable)
      assert.deepEqual(args, [])
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        killed: false,
        kill() {
          this.killed = true
        }
      })
      launched.push(child)
      return child
    },
    timeout
  )
  return { worker, launched }
}

test('one process switches voices and keeps text in JSON on stdin', async () => {
  const { worker, launched } = fixture()
  const child = launched[0]
  const line = 'Local question.\nAnother line.'
  const answer = worker.synthesize(line, 'af_bella')
  assert.deepEqual(JSON.parse(child.stdin.read()), {
    text: line,
    voice: 'Samantha'
  })
  await assert.rejects(worker.synthesize('busy', 'am_michael'), /unavailable/)
  const encoded = sample.toString('base64')
  child.stdout.write(encoded.slice(0, 4))
  child.stdout.write(encoded.slice(4) + '\n')
  assert.deepEqual(await answer, sample)
  const next = worker.synthesize('Next', 'am_michael')
  assert.deepEqual(JSON.parse(child.stdin.read()), {
    text: 'Next',
    voice: 'Daniel'
  })
  child.stdout.write(encoded + '\n')
  assert.deepEqual(await next, sample)
  assert.equal(launched.length, 1)
  worker.close()
  assert.ok(child.killed)
  await assert.rejects(worker.synthesize('closed', 'am_michael'), /unavailable/)
})
test('interrupt discards old audio and starts the next turn with a clean worker', async () => {
  const { worker, launched } = fixture()
  const controller = new AbortController()
  const first = worker.synthesize('one', 'af_heart', controller.signal)
  controller.abort()
  await assert.rejects(first, /failed/)
  assert.ok(launched[0].killed)
  await assert.rejects(worker.synthesize('cancelled', 'af_heart', controller.signal), /unavailable/)
  const second = worker.synthesize('two', 'af_heart')
  launched[0].stdout.write('AAAAAA==\n')
  launched[0].emit('exit', 0)
  launched[1].stdout.write(sample.toString('base64') + '\n')
  assert.deepEqual(await second, sample)
  worker.close()
})
test('rejects missing executables, stopped output, malformed PCM and extra messages', async () => {
  assert.throws(() => macSpeechWorker('relative'), /absolute/)
  for (const line of ['', 'not audio', 'AA==', 'AAAAAA==\nAAAAAA==']) {
    const { worker, launched } = fixture()
    const req = worker.synthesize('one', 'af_heart')
    launched[0].stdout.write(line + '\n')
    await assert.rejects(req, /failed/)
    assert.ok(launched[0].killed)
    worker.close()
  }
  const { worker, launched } = fixture(20)
  const turn = worker.synthesize('one', 'af_heart')
  launched[0].emit('error', Error('ENOENT'))
  await assert.rejects(turn, /failed/)
  await assert.rejects(worker.synthesize('two', 'af_heart'), /failed/)
  assert.ok(launched[1].killed)
  worker.close()
})

test('closing during synthesis rejects the pending request and ignores late packets', async () => {
  const { worker, launched } = fixture()
  const request = worker.synthesize('one', 'af_heart')
  worker.close()
  worker.close()
  await assert.rejects(request, /failed/)
  launched[0].stdout.write(sample.toString('base64') + '\n')
  await assert.rejects(worker.synthesize('two', 'am_michael'), /unavailable/)
  assert.equal(launched.length, 1)
})

test('bounds both the input text and the size of a partial PCM packet', async () => {
  const { worker, launched } = fixture()
  await assert.rejects(worker.synthesize('x'.repeat(2049), 'am_michael'), /unavailable/)
  const request = worker.synthesize('one', 'af_heart')
  launched[0].stdout.write('A'.repeat(3840002))
  await assert.rejects(request, /failed/)
  assert.equal(launched[0].killed, true)
  worker.close()
})
