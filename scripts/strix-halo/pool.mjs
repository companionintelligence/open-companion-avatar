// An optional, operator-provided, one-account inference broker. No key or Hub
// URL reaches the browser. Reject placement changes instead of retrying speech.
import { lstat } from 'node:fs/promises'
import { request } from 'node:http'
import { isAbsolute } from 'node:path'
import { hostname } from 'node:os'
import { clauses, model, rows, verifyRoute } from '../live-stories/turn.mjs'

export function poolModel({ socketPath, report = () => {} }) {
  const served = hostname().split('.')[0]
  async function open(signal, messages) {
    const file = await lstat(socketPath)
    if (!isAbsolute(socketPath) || !file.isSocket() || file.uid !== process.getuid() || file.mode & 0o077)
      throw Error('Expected a private Hub broker socket')
    const res = await new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          signal,
          agent: false,
          headers: {
            Host: '127.0.0.1:54505',
            'Content-Type': 'application/json'
          },
          path: messages ? '/v1/chat/completions' : '/v1/models',
          method: messages ? 'POST' : 'GET'
        },
        resolve
      )
      req.on('error', reject)
      req.end(
        messages &&
          JSON.stringify({
            model,
            messages,
            incremental: true,
            max_tokens: 96,
            temperature: 0.25
          })
      )
    })
    if (res.statusCode !== 200) {
      res.destroy()
      throw Error('Hub broker unavailable')
    }
    return res
  }

  async function* stream(messages, signal) {
    const res = await open(signal, messages)
    let meta, receipt
    try {
      for await (const row of rows(res)) {
        if (row.error || receipt) throw Error('Bad Hub stream')
        if (!meta) {
          verifyRoute(row.meta, served)
          meta = row.meta
          const tag = meta.requested
          const tier =
            typeof tag === 'string' &&
            tag.startsWith(model) &&
            /^@ctx-[1-9][0-9]*[km]$/.test(tag.slice(model.length))
          if (
            meta.backend !== 'ollama' ||
            row.done ||
            row.message ||
            (tag !== model && !tier) ||
            typeof meta.id !== 'string' ||
            !/^[a-zA-Z0-9:.@_-]{1,120}$/.test(meta.id)
          )
            throw Error('Bad Hub header')
        } else if (row.meta || row.model !== model) throw Error('Hub route changed')
        else if (row.done === true) {
          const r = row.stats
          if (
            row.done_reason !== 'stop' ||
            row.message ||
            r?.mode !== 'pool' ||
            r.request_id !== meta.id ||
            r.status !== 200 ||
            r.done !== true ||
            r.reason !== 'stop' ||
            r.backend !== meta.backend ||
            r.served !== served ||
            r.model !== model ||
            r.requested !== meta.requested
          )
            throw Error('Unverified Hub completion')
          receipt = { served, model, via: 'pool', requestId: meta.id }
        } else if (row.done || typeof row.message?.content !== 'string') throw Error('Invalid Hub content')
        yield row
      }
      if (!receipt) throw Error('Missing Hub receipt')
      report(receipt)
    } finally {
      res.destroy()
    }
  }

  return {
    // This check establishes catalog access only. Each turn proves placement.
    async resident(signal) {
      const res = await open(signal)
      let body = ''
      for await (const data of res) {
        body += data
        if (body.length > 65536) throw Error('Oversize Hub catalog')
      }
      if (!JSON.parse(body).data.some((entry) => entry.id === model)) throw Error('Missing Hub model')
      return { model, expectedNode: served, via: 'pool' }
    },
    // The catalog cannot tell whether model weights are resident. Consume
    // the entire synthetic turn, including its verified completion receipt,
    // without feeding the result into history, synthesis or the UI.
    async warmup(persona, signal) {
      const start = performance.now()
      const prompt = [
        { role: 'system', content: persona },
        { role: 'user', content: 'Say only the word Ready.' }
      ]
      let content = false
      for await (const row of stream(prompt, signal)) {
        if (row.message?.content.trim()) content = true
      }
      if (!content) throw Error('Empty Hub readiness response')
      report({ hubReadyMs: Math.round(performance.now() - start) })
    },
    async *answer(messages, signal) {
      let count = 0
      for await (const part of clauses(stream(messages, signal), served, true)) {
        if (part.meta) continue
        count += part.text.length
        if (count > 640 || part.text.length > 320 || /[<>]/.test(part.text)) throw Error('Invalid answer')
        yield part.text
      }
    }
  }
}
