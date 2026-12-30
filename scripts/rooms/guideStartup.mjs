// Share one startup across visitors. An individual disconnect must release
// its waiter without cancelling the speech/model checks for everyone else.
export function guideStartup(speech, model) {
  let state = 'starting'
  const waiters = new Set()
  function settle(next) {
    state = next
    for (const finish of waiters) finish()
  }
  const ready = Promise.all([speech, model]).then(
    () => settle('ready'),
    (error) => {
      settle('failed')
      throw error
    }
  )
  // Early scene mode can serve static files before any waiter attaches.
  ready.catch(() => {})
  return {
    ready,
    get state() { return state },
    async wait(signal) {
      signal.throwIfAborted()
      if (state === 'starting') {
        await new Promise((resolve) => {
          const finish = () => {
            signal.removeEventListener('abort', finish)
            waiters.delete(finish)
            resolve()
          }
          waiters.add(finish)
          signal.addEventListener('abort', finish, { once: true })
        })
      }
      signal.throwIfAborted()
      if (state !== 'ready') throw Error('Guide startup failed')
    }
  }
}

// The browser checks once. A cold worker can outlast a normal turn, so allow
// its startup budget, then give any fresh route probe the usual deadline.
export async function checkGuideHealth(startup, warmPool, disconnect, probe) {
  const overlap = warmPool && startup.state === 'starting'
  const deadline = (ms) => AbortSignal.any([disconnect, AbortSignal.timeout(ms)])
  await startup.wait(deadline(60_000))
  disconnect.throwIfAborted()
  if (!overlap) await probe(deadline(35_000))
}
