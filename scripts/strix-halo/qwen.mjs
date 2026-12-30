// No remote URLs, bearer keys, untrusted model names or implicit Hub fallback.
import { lstat } from 'node:fs/promises'
import { request } from 'node:http'
import { isAbsolute } from 'node:path'
import { hostname } from 'node:os'
import { randomUUID } from 'node:crypto'
import { clauses, model, rows } from '../live-stories/turn.mjs'

export function localModel({ socketPath, port = 11434 } = {}) {
  const served = hostname().split('.')[0]
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Bad local Ollama port')
  async function open(path, signal, json) {
    if (socketPath) {
      const f = await lstat(socketPath)
      if (!isAbsolute(socketPath) || !f.isSocket() || f.uid !== process.getuid() || f.mode & 0o077)
        throw Error('Expected a private Ollama socket')
    }
    const res = await new Promise((resolve, reject) => {
      const req = request(
        {
          ...(socketPath ? { socketPath } : { hostname: '127.0.0.1', port }),
          path,
          method: json ? 'POST' : 'GET',
          agent: false,
          signal,
          headers: { 'Content-Type': 'application/json' }
        },
        resolve
      )
      req.on('error', reject)
      req.end(json ? JSON.stringify(json) : undefined)
    })
    if (res.statusCode !== 200) {
      res.destroy()
      throw Error('Local Ollama request failed')
    }
    return res
  }

  async function resident(signal) {
    const res = await open('/api/ps', signal)
    let body = ''
    for await (const data of res) {
      body += data
      if (body.length > 131072) throw Error('Unexpected resident model list')
    }
    const item = JSON.parse(body).models.find((x) => x.model === model)
    if (
      !item ||
      !Number.isSafeInteger(item.size) ||
      item.size < 1 ||
      !Number.isSafeInteger(item.size_vram) ||
      item.size_vram < item.size ||
      !Number.isSafeInteger(item.context_length) ||
      item.context_length < 4096
    )
      throw Error('Load Qwen4 fully on the local GPU with at least 4096 tokens first')
    return {
      model,
      served,
      backend: 'ollama',
      gpuBytes: item.size_vram,
      context: item.context_length
    }
  }

  async function* stream(messages, signal, prime = false) {
    // Match the resident context instead of creating a second, competing model runner.
    const before = await resident(signal)
    const res = await open('/api/chat', signal, {
      model,
      messages,
      stream: true,
      think: false,
      ...(socketPath ? { keep_alive: -1 } : {}),
      options: { num_ctx: before.context, num_predict: prime ? 1 : 96, temperature: 0.25 }
    })
    try {
      yield {
        meta: {
          status: 200,
          id: randomUUID(),
          served,
          backend: 'ollama',
          reported: model
        }
      }
      for await (const row of rows(res)) {
        if (
          row.meta ||
          row.error ||
          row.model !== model ||
          (row.done && row.done_reason !== 'stop' && !(prime && row.done_reason === 'length')) ||
          typeof row.message?.content !== 'string'
        )
          throw Error('Incomplete Qwen4 reply')
        if (row.done) {
          const after = await resident(signal)
          if (before.context !== after.context) throw Error('Ollama context changed')
        }
        yield row
      }
    } finally {
      res.destroy()
    }
  }

  return {
    resident,
    async prime(persona, signal) {
      // Drain exactly one inference on the static prefix. Only the runner's
      // KV cache can survive this call. No generated text is returned.
      const messages = [{ role: 'system', content: persona }]
      for await (const row of stream(messages, signal, true)) {
        if (row.done) return
      }
      throw Error('Incomplete Qwen4 prefill')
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
