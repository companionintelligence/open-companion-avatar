import assert from 'node:assert/strict'
import { test } from 'node:test'
import { conversation } from './conversation.mjs'

test('remember only the last four committed spoken turns for this session', async () => {
  const calls = []
  const generate = async (question, name, history) => {
    calls.push({ question, name, history })
    return '  ' + question.repeat(321) + '  '
  }
  const chat = conversation(generate)
  const turns = []
  for (const question of 'abcdef') {
    const reply = await chat.ask(question, 'Mara')
    assert.deepEqual(calls.at(-1), { question, name: 'Mara', history: turns.slice(-4) })
    assert.equal(reply.line, question.repeat(320))
    reply.commit()
    reply.commit()
    turns.push({ q: question, a: reply.line })
  }
  await conversation(generate).ask('g', 'Mara')
  assert.deepEqual(calls.at(-1).history, [])
})

test('a newer question supersedes both pending replies and late playback commits', async () => {
  const slow = Promise.withResolvers()
  const calls = []
  const chat = conversation((q, name, history) => {
    calls.push(history)
    return q === 'slow' ? slow.promise : 'answer'
  })
  const first = await chat.ask('first', 'Mara')
  const late = chat.ask('slow', 'Mara')
  const latest = await chat.ask('latest', 'Mara')
  first.commit()
  latest.commit()
  slow.resolve('too late')
  assert.equal(await late, undefined)
  await chat.ask('next', 'Mara')
  assert.deepEqual(calls, [[], [], [], [{ q: 'latest', a: 'answer' }]])
})

for (const op of ['interrupt', 'reset', 'urgent']) {
  test(op + ' cancels pending text and prevents a late playback commit', async () => {
    const slow = Promise.withResolvers()
    const calls = []
    const chat = conversation((q, name, history) => {
      calls.push({ q, history })
      return q === 'slow' ? slow.promise : 'spoken'
    })
    const cancel = async () => {
      if (op !== 'urgent') return chat[op]()
      const reply = await chat.ask('I want to kill myself', 'Mara')
      assert.match(reply.line, /crisis line/)
      reply.commit()
    }
    const remembered = [{ q: 'first', a: 'spoken' }]
    const after = op === 'interrupt' ? remembered : []
    const first = await chat.ask('first', 'Mara')
    first.commit()
    const pending = chat.ask('slow', 'Mara')
    await cancel()
    slow.resolve('obsolete')
    assert.equal(await pending, undefined)
    const playing = await chat.ask('playing', 'Mara')
    await cancel()
    playing.commit()
    await chat.ask('next', 'Mara')
    assert.deepEqual(calls, [
      { q: 'first', history: [] },
      { q: 'slow', history: remembered },
      { q: 'playing', history: after },
      { q: 'next', history: after }
    ])
  })
}

test('invalid or failed local answers leave prior context intact', async () => {
  const chat = conversation(async (q, name, history) => {
    if (q === 'first') return 'one'
    assert.deepEqual(history, [{ q: 'first', a: 'one' }])
    if (q === 'offline') throw Error('offline')
    if (q === 'blank') return '   '
    if (q === 'next') return 'two'
  })
  const first = await chat.ask('first', 'Mara')
  first.commit()
  await assert.rejects(chat.ask('offline', 'Mara'), /offline/)
  for (const q of ['blank', 'missing']) await assert.rejects(chat.ask(q, 'Mara'), /Empty local reply/)
  assert.equal((await chat.ask('next', 'Mara')).line, 'two')
})
