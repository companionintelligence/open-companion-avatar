import { lstatSync } from 'node:fs'
import { request } from 'node:http'
import { spoken } from '../../../scripts/rooms/guide.mjs'
import { museumSpeech } from '../../../scripts/rooms/speechPool.mjs'

const model = 'qwen4:35b-a3b'
const digest = '26a6ecb4f76f4cd753660a0f4d54556ae3d123e7305c86cab58f8eceaab1a3f1'
const endpoint = '/run/ci-june-qwen.sock'
const speech = () => '/run/user/' + process.getuid() + '/companion-avatar-speech/speech.sock'

function check(ok) {
  if (!ok) throw Error('Invalid local response')
}

export function placement(value) {
  const [m] = value.models
  check(
    value.models.length === 1 &&
      m.name === model &&
      m.digest.replace(/^sha256:/, '') === digest &&
      m.context_length === 4096 &&
      Number.isSafeInteger(m.size) &&
      m.size > 0 &&
      m.size_vram === m.size &&
      Date.parse(m.expires_at) >= Date.UTC(2100, 0)
  )
}

function local(signal, messages) {
  const st = lstatSync(endpoint)
  check(st.isSocket() && st.uid === process.getuid() && (st.mode & 0o777) === 0o600)
  const body =
    messages &&
    JSON.stringify({
      model,
      messages,
      think: false,
      stream: true,
      keep_alive: -1,
      options: { num_ctx: 4096, temperature: 0.25, num_predict: 140 },
    })
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: endpoint,
        path: body ? '/api/chat' : '/api/ps',
        method: body ? 'POST' : 'GET',
        agent: false,
        signal,
        headers: body
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(body),
            }
          : {},
      },
      (res) => {
        if (res.statusCode === 200) resolve(res)
        else {
          res.destroy()
          reject(Error('Unavailable'))
        }
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

export async function* lines(stream, signal) {
  let buffer = '',
    total = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  for await (const chunk of stream) {
    signal.throwIfAborted()
    total += chunk.length
    check(total <= 256 * 1024)
    buffer += decoder.decode(chunk, { stream: true })
    let end
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      if (line.trim()) yield JSON.parse(line)
    }
  }
  buffer += decoder.decode()
  if (buffer.trim()) yield JSON.parse(buffer)
}

export function localHost(call = local, speaker = () => museumSpeech(speech())) {
  const verify = async (signal) => {
    const body = await call(signal)
    const parts = []
    let size = 0
    for await (const chunk of body) {
      check((size += chunk.length) <= 32768)
      parts.push(chunk)
    }
    placement(JSON.parse(Buffer.concat(parts).toString('utf8')))
  }
  let live
  const speechClient = () => {
    if (!live) {
      live = speaker()
      // The initial probe is also observed if the caller cancels before ready.
      live.ready.catch(() => {
        live = undefined
      })
    }
    return live
  }
  return {
    async health(signal) {
      const tts = live ? live.health(signal) : speechClient().ready
      await Promise.all([verify(signal), tts])
      return { type: 'health', ready: true }
    },
    async chat(signal, { messages }, emit) {
      await verify(signal)
      const stream = await call(signal, messages)
      let done = false,
        reply = ''
      for await (const row of lines(stream, signal)) {
        check(
          row.model === model && !row.error && !done && !row.message?.tool_calls && !row.message?.thinking
        )
        const content = row.message?.content ?? ''
        check(typeof content === 'string' && reply.length + content.length <= 4096)
        if (content) {
          reply += content
          check(!/<\/?(?:think|tool|analysis)/i.test(reply))
          emit({ type: 'chunk', content })
        }
        if (row.done === true) {
          check(row.done_reason === 'stop' && reply.trim())
          done = true
        }
      }
      check(done)
      await verify(signal)
      return { type: 'done' }
    },
    async tts(signal, { text }) {
      const client = speechClient()
      await client.ready
      const clip = await client.call({ voice: 'bf_emma', text }, signal)
      const { audio, contentType, timings } = spoken(clip)
      return { type: 'speech', audioBase64: audio, contentType, timings }
    },
  }
}
