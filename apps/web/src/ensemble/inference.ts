import { readTurn, type CastLLMState, type TurnRequest } from '@ci-avatar/core'

type BrowserSession = {
  prompt(text: string, options: { signal: AbortSignal; responseConstraint: object }): Promise<string>
  destroy(): void
}
type DeviceModel = {
  availability(): Promise<string>
  create(options: {
    signal: AbortSignal
    initialPrompts: { role: 'system'; content: string }[]
  }): Promise<BrowserSession>
}

function deviceModel() {
  return (globalThis as typeof globalThis & { LanguageModel?: DeviceModel }).LanguageModel
}

export function studioHere() {
  return (
    ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) &&
    !!document.querySelector('meta[name="island-studio"][content="local"]')
  )
}

export type Engine = CastLLMState['engine']
// Only the site's own Pages deployments offer hosted inference. A self-hosted
// copy or local demo must never start sending dialogue to a public service.
export function hosted(engine: Engine) {
  const host = location.hostname
  return (
    !engine &&
    location.protocol === 'https:' &&
    (['opencompanion.org', 'avatar.ci.computer', 'avatars-zbe.pages.dev'].includes(host) ||
      host.endsWith('.avatars-zbe.pages.dev'))
  )
}
export function source(engine: Engine) {
  if (studioHere()) return 'Local studio'
  if (engine) return 'WebLLM'
  if (hosted(engine)) return 'Online cast'
  if (deviceModel()) return 'Browser AI'
  return undefined
}

export async function browserReady() {
  try {
    const model = deviceModel()
    return !!model && (await model.availability()) !== 'unavailable'
  } catch {
    return false
  }
}

function schema(choices: string[]) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['action', 'lead', 'reply'],
    properties: { action: { type: 'string', enum: choices }, lead: { type: 'string' }, reply: { type: 'string' } }
  }
}

function decode(value: unknown) {
  if (typeof value !== 'string' || value.length > 600000 || !value.startsWith('UklGR')) throw Error('No speech')
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0)).buffer
}

export async function generate(
  request: TurnRequest,
  visitor: string,
  engine: Engine,
  signal: AbortSignal,
  visit?: object
) {
  const { system, context, choices } = request
  const online = hosted(engine)
  if (studioHere() || online) {
    const response = await fetch('/api/scene-turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      body: JSON.stringify(online ? visit : request),
      cache: 'no-store',
      signal
    })
    if (!response.ok) throw Error(response.status === 429 ? 'Cast rate limit' : 'Studio unavailable')
    const data = await response.json()
    if (online) return { turn: readTurn(data, request, visitor), clips: undefined }
    if (!Array.isArray(data.clips) || data.clips.length !== 2) throw Error('Missing voice')
    return { turn: readTurn(data, request, visitor), clips: data.clips.map(decode) as ArrayBuffer[] }
  }
  const constraint = schema(choices)
  let answer: string
  if (engine) {
    const interrupt = () => engine.interruptGenerate()
    signal.addEventListener('abort', interrupt, { once: true })
    try {
      const result = await engine.chat.completions.create({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: context }
        ],
        max_tokens: 175,
        temperature: 0.7,
        stream: false,
        response_format: { type: 'json_object', schema: JSON.stringify(constraint) }
      })
      answer = result.choices[0].message.content ?? ''
    } finally {
      signal.removeEventListener('abort', interrupt)
    }
  } else {
    const model = deviceModel()
    if (!model || (await model.availability()) === 'unavailable') throw Error('No local model')
    signal.throwIfAborted()
    const session = await model.create({ signal, initialPrompts: [{ role: 'system', content: system }] })
    try {
      answer = await session.prompt(context, { signal, responseConstraint: constraint })
    } finally {
      session.destroy()
    }
  }
  return { turn: readTurn(JSON.parse(answer), request, visitor), clips: undefined }
}
