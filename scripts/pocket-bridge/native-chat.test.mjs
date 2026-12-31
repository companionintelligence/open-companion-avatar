import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { resolve } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { nativeChat } from './native-chat.mjs'
import { start } from './host.mjs'

const options = { library: resolve('developer-library'), pack: resolve('private-model-pack') }
function fixture(timeout = 2000) {
  const procs = []
  const model = nativeChat(
    options,
    (executable, args) => {
      assert.equal(executable, 'python3')
      assert.deepEqual(args.slice(0, 3), ['-I', '-B', '-u'])
      assert.deepEqual(args.slice(-2), [options.library, options.pack])
      const p = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        killed: false,
        kill() {
          this.killed = true
        }
      })
      procs.push(p)
      return p
    },
    timeout
  )
  return { model, procs }
}
const ready = (p) => p.stdout.write('{"ready":true}\n')
const reply = (p, value) => p.stdout.write(JSON.stringify({ reply: value }) + '\n')
test('native chat opens once, sends structured history on stdin and closes cleanly', async () => {
  const { model, procs } = fixture()
  const opened = model.ready()
  ready(procs[0])
  assert.equal(await opened, true)
  const answer = model.answer('first?', [], 'Guide.')
  await tick()
  const a = JSON.parse(procs[0].stdin.read())
  assert.equal(a.question, 'first?')
  assert.match(a.role, /Guide/)
  procs[0].stdout.write('{"rep')
  procs[0].stdout.write('ly":"Hello!"}\n')
  assert.equal(await answer, 'Hello!')
  const second = model.answer(
    'Follow-up?',
    Array.from({ length: 6 }, (_, i) => ({ q: 'q' + i, a: 'reply' })),
    'Guide.'
  )
  await tick()
  const b = JSON.parse(procs[0].stdin.read())
  assert.doesNotMatch(b.question, /q0|q1/)
  assert.match(b.question, /q2.*q5/)
  assert.ok(b.question.endsWith('Follow-up?'))
  assert.doesNotMatch(b.role, /q2|Follow-up/)
  reply(procs[0], 'Yes.')
  assert.equal(await second, 'Yes.')
  assert.equal(procs.length, 1)
  model.close()
  assert.equal(procs[0].stdin.writableEnded, true)
  await assert.rejects(model.ready(), /unavailable/)
})
test('native chat cancellation kills in-flight inference and blocks stale replies', async () => {
  const { model, procs } = fixture()
  const first = model.answer('one', [], 'role')
  ready(procs[0])
  await tick()
  model.cancel()
  await assert.rejects(first, /failed/)
  assert.ok(procs[0].killed)
  const second = model.answer('two', [], 'role')
  ready(procs[1])
  await tick()
  reply(procs[0], 'late')
  procs[0].emit('exit')
  reply(procs[1], 'new')
  assert.equal(await second, 'new')
  model.close()
})
test('native worker fails closed on malformed messages, timeout or unavailable pack', async () => {
  assert.throws(() => nativeChat({ library: 'relative', pack: 'relative' }), /absolute/)
  for (const invalid of ['no', '{"ready":false}', '{}', '{"ready":true}\n{}']) {
    const { model, procs } = fixture()
    const started = model.ready()
    procs[0].stdout.write(invalid + '\n')
    await assert.rejects(started, /failed/)
    assert.ok(procs[0].killed)
    model.close()
  }
  const { model, procs } = fixture(15)
  await assert.rejects(model.ready(), /failed/)
  assert.ok(procs[0].killed)
  model.close()
  const broken = nativeChat(options)
  await assert.rejects(broken.ready(), /failed/)
  broken.close()
})
test('native chat cannot be selected for a read-only Hub session', async () => {
  await assert.rejects(start({ native: options, readonly: true }), /cannot be combined/)
})
