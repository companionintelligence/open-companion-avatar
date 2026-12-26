// Optional one-user bridge for the private museum simulator. No bearer token or HTTP fallback.
import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { request } from 'node:http'
import { isAbsolute } from 'node:path'
import { rows } from '../live-stories/turn.mjs'
import { guideModel, guideNode } from './guide.mjs'

export function dedicated(socketPath) {
  return async function* ask({ messages }, signal) {
    signal.throwIfAborted()
    const expected = guideNode()
    if (!isAbsolute(socketPath) || !process.getuid) throw Error('Expected a local Unix socket')
    const file = await lstat(socketPath)
    if (!file.isSocket() || file.uid !== process.getuid() || (file.mode & 0o077) !== 0)
      throw Error('Expected an owner-only socket')
    const body = {
      model: guideModel,
      messages,
      think: false,
      stream: true,
      keep_alive: -1,
      options: { num_ctx: 4096, num_predict: 96, temperature: 0.25 }
    }
    const res = await new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          method: 'POST',
          path: '/api/chat',
          headers: { 'Content-Type': 'application/json' },
          signal,
          agent: false
        },
        resolve
      )
      req.on('error', reject)
      req.end(JSON.stringify(body))
    })
    try {
      const h = res.headers
      if (
        res.statusCode !== 200 ||
        h['x-june-host'] !== expected ||
        h['x-june-route'] !== 'dedicated' ||
        h['x-june-backend'] !== 'ollama'
      )
        throw Error('Unverified dedicated worker')
      let started = false
      let finished = false
      for await (const row of rows(res)) {
        if (
          finished ||
          row.error ||
          row.meta ||
          row.model !== guideModel ||
          (row.done && row.done_reason !== 'stop')
        )
          throw Error('Invalid dedicated reply')
        if (!started) {
          yield {
            meta: {
              status: 200,
              served: expected,
              backend: 'ollama',
              connection: 'dedicated',
              id: randomUUID(),
              reported: row.model
            }
          }
          started = true
        }
        finished = row.done === true
        // A final question often arrives well before the worker's residency
        // check. Let the phrase splitter see that boundary without waiting
        // for the terminal packet. Still require the terminal packet for history.
        const text = row.message?.content
        if (!finished && typeof text === 'string' && /[?!]$/.test(text))
          yield { ...row, message: { ...row.message, content: text + ' ' } }
        else yield row
      }
      if (!finished) throw Error('Interrupted dedicated reply')
    } finally {
      res.destroy()
    }
  }
}
