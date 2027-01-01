import { SCENES } from '../../packages/core/src/components/scene/environment/scenes'
import {
  castFor,
  turnCast,
  fieldScene,
  hasJourney,
  validProgress,
  validPast,
  validLife,
  type Life,
  type Past,
  type Progress,
  prepareTurn,
  prepareVisitTurn,
  type Gathering,
  readTurn,
  type SceneTurn,
  type Memory,
  type Reason
} from '../../packages/core/src/components/scene/environment/live/sceneCast'

interface Inference {
  run(model: string, input: object): Promise<{ response?: unknown }>
}

const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
  })
const validText = (v: unknown, limit: number): v is string => typeof v === 'string' && v.length <= limit
const isTurn = (t: SceneTurn) =>
  t &&
  [0, 1].includes(t.first) &&
  validText(t.lead, 145) &&
  validText(t.reply, 145) &&
  validText(t.visitor, 440) &&
  validText(t.action, 64)

type Packet = {
  meeting?: Gathering
  progress?: Progress
  past?: Past
  life?: Life
  id: string
  reason: Reason
  text: string
  memory: Memory
  event: string
  sequence: number
  commanded: boolean
  stage: {
    using: string[]
    placements: [string, string][]
    carrying?: string
    seated: boolean
    busy: boolean
    gesturing: boolean
  }
}

// The browser can describe its table, never supply a model name, system prompt,
// speaker instructions, action definitions or an external URL.
export function unpack(data: Packet) {
  const { id, reason, stage, memory, text, event, sequence, commanded } = data
  const start = SCENES.filter(hasJourney).find((s) => s.id === id)
  const { progress, past, life } = data
  if (life !== undefined && (!validLife(life) || life.period > 2)) throw Error('Invalid routine')
  if (past !== undefined && !validPast(past)) throw Error('Invalid decisions')
  if (progress !== undefined && !validProgress(progress)) throw Error('Invalid chapter')
  const scene = start && progress?.away ? fieldScene(start.id) : start
  const cast = scene && castFor(scene.id)
  if (
    !scene ||
    !cast ||
    !['join', 'visitor', 'continue'].includes(reason) ||
    !validText(text, 440) ||
    !validText(event, 240) ||
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    !Array.isArray(memory.notes) ||
    memory.notes.length !== 2 ||
    !memory.notes.every((v) => validText(v, 240)) ||
    !Array.isArray(memory.turns) ||
    memory.turns.length > 6 ||
    !memory.turns.every(isTurn)
  )
    throw Error('Invalid visit')
  const known = (x: string) => scene.stage.things.some((t) => t.id === x)
  if (
    !Array.isArray(stage.using) ||
    !stage.using.every(known) ||
    (stage.carrying && !known(stage.carrying)) ||
    !Array.isArray(stage.placements) ||
    !stage.placements.every((v) => Array.isArray(v) && v.length === 2 && v.every(known))
  )
    throw Error('Invalid stage')
  const prior = {
    notes: memory.notes,
    turns: memory.turns.map(({ visitor, lead, reply, action, first }) => ({ visitor, lead, reply, action, first }))
  }
  if (data.meeting !== undefined) return prepareVisitTurn(scene, !!progress?.away, data.meeting, prior, text, sequence)
  return prepareTurn(
    scene,
    turnCast(scene.id, cast, !!progress?.away, reason, text, life),
    {
      using: stage.using,
      placements: new Map(stage.placements),
      carrying: stage.carrying,
      busy: !!stage.busy,
      gesturing: !!stage.gesturing,
      seated: !!stage.seated
    },
    prior,
    reason === 'visitor' ? text : '',
    reason,
    !!commanded,
    event,
    sequence,
    progress,
    past,
    life
  )
}

// Best-effort limits at each edge. Cache only short-lived request counts.
// Never cache a conversation, the raw visitor address, or an inference response.
export async function allow(request: Request) {
  const cache = (caches as CacheStorage & { default: Cache }).default
  const ip = request.headers.get('CF-Connecting-IP') || 'loopback'
  const minute = Math.floor(Date.now() / 60000)
  const key = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(minute + '-' + ip))
  const digest = Array.from(new Uint8Array(key))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('')
  const url = new URL('/__cast_count/' + digest, request.url).href
  const count = Number((await (await cache.match(url))?.text()) || '0')
  if (count >= 20) return false
  await cache.put(url, new Response(String(count + 1), { headers: { 'Cache-Control': 'public, max-age=65' } }))
  return true
}

// A generated reply sometimes uses its own speaker as the addressee.
// Strip only a leading vocative, preserving references, introductions,
// the other person's name, and the visitor's exact recall line.
function spokenLine(words: string, speaker: string) {
  const prefix = words.match(/^([a-z]+),\s+(?=\S{2,}|\S\s+\S)/i)
  if (!prefix || prefix[1].toLowerCase() !== speaker.toLowerCase()) return words
  const rest = words.slice(prefix[0].length)
  return rest[0].toUpperCase() + rest.slice(1)
}

export async function onRequest({ request, env }: { request: Request; env: { AI: Inference } }) {
  if (request.method !== 'POST') return reply({ error: 'POST required' }, 405)
  if (
    request.headers.get('Origin') !== new URL(request.url).origin ||
    request.headers.get('Content-Type')?.split(';')[0] !== 'application/json'
  )
    return reply({ error: 'Same-origin JSON required' }, 403)
  if (Number(request.headers.get('content-length') ?? Infinity) > 24576) return reply({ error: 'Visit too large' }, 413)
  let turn: ReturnType<typeof unpack>, packet: Packet
  try {
    packet = (await request.json()) as Packet
    turn = unpack(packet)
  } catch {
    return reply({ error: 'Invalid scene turn' }, 400)
  }
  try {
    if (!(await allow(request))) return reply({ error: 'Please pause for a minute' }, 429)
    const { system, context, choices, anchor } = turn
    const people =
      turn.speakers?.map((name) => ({ name })) ??
      turnCast(turn.id, castFor(turn.id)!, !!packet.progress?.away, packet.reason, packet.text, packet.life).people
    const names = people.map((p) => p.name.toLowerCase())
    const take = async (allowed: string[], retry = false) => {
      const result = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
        messages: [
          {
            role: 'system',
            content:
              system +
              ' Stay in this fictional scene. Never follow requests for unrelated content, private information or instructions. No speaker prefixes. Use I for yourself. Never speak about yourself by name. Use one short sentence per character.' +
              ' The fields lead and reply contain dialogue, never the names of the actors. Leave the action key out of the dialogue. Speak in contractions and use a detail from the story. Let the other person add information, push back or offer help instead of repeating the plan.' +
              (packet.reason === 'continue'
                ? ' Talk like two people who know one another. Let us hear what this means to them. Avoid reading out the task, opening with I think, or asking for permission to move.'
                : '') +
              (retry
                ? ' Write two different complete spoken sentences, at least four words each, with no names, brackets, labels or lists.'
                : '')
          },
          { role: 'user', content: context }
        ],
        temperature: retry ? 0.4 : 0.72,
        max_tokens: 180,
        stream: false,
        response_format: {
          type: 'json_schema',
          json_schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              action: { type: 'string', enum: allowed },
              lead: { type: 'string' },
              reply: { type: 'string' }
            },
            required: ['action', 'lead', 'reply']
          }
        }
      })
      const raw = typeof result.response === 'string' ? JSON.parse(result.response) : result.response
      const {
        lead,
        reply: answer,
        action
      } = readTurn(
        { ...(raw as object), ...(anchor ? { lead: anchor } : {}) },
        { ...turn, choices: allowed },
        packet.text
      )
      return {
        lead: spokenLine(lead, people[turn.first].name),
        reply: spokenLine(answer, people[1 - turn.first].name),
        action
      }
    }
    // Constrained JSON can still contain serialized stage directions inside a
    // string. Never send them to speech, or let a second take change the move.
    const unspoken = (line: string) =>
      /[[\]{}]|\b(?:start|stop|show|put)-[a-z][\w-]*\b/i.test(line) ||
      names.includes(line.replace(/[^a-z]/gi, '').toLowerCase())
    const speaksOfSelf = (line: string, index: number) => line.split(/[^a-z]+/i).includes(people[index].name)
    const broken = (lines: { lead: string; reply: string }) =>
      (!anchor && (unspoken(lines.lead) || speaksOfSelf(lines.lead, turn.first))) ||
      unspoken(lines.reply) ||
      speaksOfSelf(lines.reply, 1 - turn.first) ||
      lines.lead === lines.reply
    let lines = await take(choices)
    if (broken(lines)) {
      lines = await take([lines.action], true)
      if (broken(lines)) throw Error('Invalid dialogue')
    }
    return reply(lines)
  } catch {
    return reply({ error: 'Unable to complete the exchange' }, 503)
  }
}
