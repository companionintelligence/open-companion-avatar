import assert from 'node:assert/strict'
import test from 'node:test'
import { returnPool } from './call-return.mjs'

function fixture(t, capacity = 6) {
  const opened = []
  const create = (fail) => async (actor, send, signal, profile) => {
    const view = {
      actor,
      fail,
      signal,
      profile,
      captures: [send],
      async pauseCapture() {
        if (this.used) throw Error('used')
      },
      async startCapture(next, prefs) {
        assert.equal(prefs.photo, undefined)
        this.captures.push(next)
      },
    }
    opened.push(view)
    return view
  }
  const pool = returnPool(create, capacity)
  t.after(pool.close)
  async function claim(owner, photo, fail = assert.fail) {
    const life = new AbortController()
    const view = await pool.checkout(owner, fail, 'mara', () => {}, life.signal, {
      photo,
    }).ready
    return {
      view,
      end() {
        life.abort()
        view.close()
      },
      park() {
        view.park()
        life.abort()
        view.close()
      },
    }
  }
  return { pool, opened, claim }
}

test('a rapid return resumes only the same private tab, pixels and capture', async (t) => {
  const { opened, claim } = fixture(t)
  const first = await claim('a', 'photo')
  first.park()
  const other = await claim('b', 'photo')
  other.park()
  const different = await claim('a', 'different')
  different.park()
  let failed = false
  const again = await claim('a', 'photo', () => {
    failed = true
  })
  assert.equal(opened.length, 3)
  assert.equal(opened[0].captures.length, 2)
  assert.notEqual(opened[0].captures[0], opened[0].captures[1])
  opened[0].fail()
  assert.equal(failed, true)
  again.end()
  assert.ok(opened[0].signal.aborted)
})

test('a used guest can only carry a bounded fit and ending a visit forgets it', async (t) => {
  const { opened, claim, pool } = fixture(t)
  const a = await claim('a', 'photo')
  opened[0].profile.fit.learnt('fitted')
  opened[0].used = true
  a.park()
  const b = await claim('a', 'photo')
  assert.ok(opened[0].signal.aborted)
  assert.equal(opened[1].profile.fit.made, 'fitted')
  b.park()
  pool.clear('a')
  assert.ok(opened[1].signal.aborted)
  const c = await claim('a', 'photo')
  assert.equal(opened[2].profile.fit.made, undefined)
  c.end()
})

test('parked browsers are evicted by capacity, timeout and shutdown', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { claim, opened, pool } = fixture(t, 2)
  for (const user of ['a', 'b', 'c']) (await claim(user)).park()
  assert.deepEqual(
    opened.map((v) => v.signal.aborted),
    [true, false, false]
  )
  t.mock.timers.tick(61000)
  assert.ok(opened.every((v) => v.signal.aborted))
  ;(await claim('d')).park()
  pool.close()
  assert.ok(opened[3].signal.aborted)
})

test('a switch during a guest fit preserves one job across repeated returns, only until hangup', async (t) => {
  const fit = Promise.withResolvers()
  const events = []
  let count = 0,
    job
  const pool = returnPool(() => async (_actor, _send, signal) => {
    count++
    job = signal
    await fit.promise
    return {
      async pauseCapture() {
        events.push('pause')
      },
      async startCapture(send) {
        events.push(send)
      },
    }
  })
  t.after(pool.close)
  const claim = (name) => {
    const life = new AbortController()
    const handle = pool.checkout('visit', assert.fail, 'mara', name, life.signal, { photo: 'face' })
    return {
      ...handle,
      leave() {
        handle.park()
        life.abort()
      },
    }
  }
  const one = claim('one')
  one.leave()
  const two = claim('two')
  two.leave()
  const three = claim('three')
  assert.equal(job.aborted, false)
  fit.resolve()
  const result = await Promise.all([one.ready, two.ready, three.ready])
  assert.equal(count, 1)
  assert.deepEqual(events, ['pause', 'two', 'pause', 'three'])
  result[0].close()
  result[1].close()
  assert.equal(job.aborted, false)
  result[2].close()
  assert.ok(job.aborted)
})
