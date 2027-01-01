import { distance, type Action, type Stage } from '@ci-avatar/engine/walk'
import { locusInUrl } from '../../components/gallery/locusScenes'
import { locusVisit } from '../../components/scene/environment/locus/visit'
import type { ConversationMessage } from '../conversation/conversationType'
import { LocusLive } from '../llm/locusChat'
import { inRealRoom } from './realRoom'
import { director, StageState } from './stageService'

type Plan = 'view' | 'lamp' | 'on' | 'off' | 'walk'
type Choice = { action: Action } | { line: string } | 'conversation'

function here() {
  if (typeof window === 'undefined') return
  const id = locusInUrl(window.location?.search ?? '')
  if (!id || inRealRoom()) return
  const { stage } = locusVisit(id)
  if (director.stage !== stage) return
  return stage
}

const words = (text: string) => text.toLowerCase().replace(/’/g, "'").trim()
  .replace(/[.!?]+$/, '').replace(/[, ]+/g, ' ').trim()

// Speech recognition can remove punctuation. Also guard reported speech and plans in plain words.
// This guard runs before the usual order grammar, which can pick an order out of a longer sentence.
function discussing(text: string) {
  return /["“”‘«»\x60]|(?:^|\s)['’]|['’](?:\s|$)/u.test(text) ||
    /\b(?:if|suppose|imagine|pretend|maybe|hypothetically|would have|could have|what (?:would|if|did)|how would|said|says?|quoted?|repeat|write|remember|remind|forget|plan(?:ned|ning)?|next (?:time|visit)|later|tomorrow|yesterday|last (?:time|visit)|not|never|no|without|instead of|cannot|[a-z]+n['’]?t)\b/i.test(text)
}

function walk(text: string) {
  return /^(?:(?:take|go for|have) a (?:(?:short|little|quick) )?(?:walk|stroll|wander)|(?:walk|stroll|look|wander) around|explore|stretch (?:our|your) legs)(?: together| with me| with you)?$/.test(text)
}

function signal(text: string): Plan | undefined {
  if (/^(?:(?:light|light up|send|turn on|switch on) (?:our |the )?(?:signal(?: lamp)?|lamp|beacon)|(?:switch|turn) (?:the |our )?(?:signal(?: lamp)?|lamp|beacon) on|brighten (?:it|things|this place) up(?: a little)?)$/.test(text)) return 'on'
  if (/^(?:(?:extinguish|put out|dim|turn off|switch off) (?:our |the )?(?:signal(?: lamp)?|lamp|beacon)|(?:switch|turn) (?:the |our )?(?:signal(?: lamp)?|lamp|beacon) off|make it dark(?: again)?)$/.test(text)) return 'off'
}

function show(target: string, sight: string): Plan | undefined {
  const noun = target.replace(/^(?:the|our|that|those) /, '')
  if (noun === sight || noun === 'view' || noun === 'scenery') return 'view'
  if (/^(?:signal(?: lamp)?|lamp|beacon)$/.test(noun)) return 'lamp'
}

/** A complete final question can invite a reply. Never feed generated words into the order parser. */
function invitation(line: string, sight: string): Plan | undefined {
  const match = line.match(/(?:^|[.!]\s+)(?:shall (?:i|we)|can i|would you like (?:me |us )?to|want (?:me |us )?to) ([^?!.\n]+)\?$/i)
  if (!match || line.indexOf('?') !== line.length - 1 || discussing(match[1])) return
  const ask = words(match[1])
  const target = ask.match(/^(?:show you|take you (?:over )?to|point out|see|visit) (.+)$/)
  if (target) return show(target[1], sight)
  if (walk(ask)) return 'walk'
  // The stage's own introduction to the lamp uses a pronoun with an explicit antecedent.
  if (ask === 'switch it on' && /signal lamp\./i.test(line)) return 'on'
  return signal(ask)
}

/** A visitor's own words, always matched from beginning to end. Explicit orders still use takeOrders. */
function request(text: string, sight: string): Plan | undefined {
  const ask = text.replace(/^(?:please )?(?:(?:can|could|will|would|shall|may) (?:i|we|you)|let's|let us|i(?:'d| would) (?:like|love)(?: you)? to|i want (?:you )?to|would you mind|how about) (?:please )?/, '')
    .replace(/ please$/, '').replace(/^(turn|switch|light|walk|show)ing /, '$1 ').replace(/^taking /, 'take ')
  if (ask !== text && (walk(ask) || ask === 'show me around')) return 'walk'
  const target = ask.match(/^(?:take (?:me|us) (?:over )?to|walk (?:me|us) (?:over )?to|lead (?:me|us) to|point out|visit|see|(?:get|take|have) a closer look at|demonstrate) (.+)$/)
  if (target) return show(target[1], sight)
  const closer = text.match(/^i(?:'d| would) (?:like|love) a closer look at (.+)$/)
  if (closer) return show(closer[1], sight)
  if (/^(?:(?:show me|demonstrate) how (?:the )?(?:signal|lamp) works|give (?:me|us) a demonstration of the signal)$/.test(ask)) return 'lamp'
  if (ask !== text) return signal(ask)
}

/** A short walk has an end. The farther of the two real stops is reachable even on the train. */
function order(plan: Plan, stage: Stage): Action {
  if (plan === 'walk') {
    const [view, lamp] = stage.things
    const farther = distance(director.position, view.stand!) > distance(director.position, lamp.stand!)
    return { do: 'go', to: farther ? view.id : lamp.id }
  }
  if (plan === 'view' || plan === 'lamp') return { do: 'show', what: plan === 'view' ? 'view' : 'signal' }
  return { do: 'use', what: 'signal', on: plan === 'on' }
}

function scope(stage: Stage, model: string, provider: string | undefined) {
  const { visit } = StageState.get()
  return { stage, visit, model, provider, session: LocusLive.get().session, lit: director.using.includes('signal') }
}

/** Offers belong to the displayed reply, never to a saved transcript or the previous guided visit. */
export class LocusActions {
  private pending?: ReturnType<typeof scope> & { plan: Plan; line: string; until: number }

  clear() {
    this.pending = undefined
  }

  said(line: string, model: string, provider: string | undefined) {
    this.clear()
    const stage = here()
    if (!stage || !StageState.get().ready) return
    const plan = invitation(line.trim(), stage.things[0].words[0])
    if (plan) this.pending = { ...scope(stage, model, provider), plan, line: line.trim(), until: Date.now() + 60000 }
  }

  next(text: string, model: string, provider: string | undefined, previous: ConversationMessage | undefined, danger: boolean): Choice | undefined {
    const offer = this.pending
    this.clear()
    const stage = here()
    if (!stage) return
    const said = words(text)
    // A request for urgent help takes precedence over moving, but a clear stop still works.
    if (danger) return /\b(?:stop|be quiet)\b/.test(said) && !discussing(text) ? { action: { do: 'stop' } } : 'conversation'

    const now = scope(stage, model, provider)
    if (offer && previous && !previous.isUser && !previous.reported && !previous.notice &&
        previous.text.trim() === offer.line && Date.now() < offer.until && StageState.get().ready &&
        offer.stage === stage && offer.visit === now.visit && offer.model === model &&
        offer.provider === provider && offer.session === now.session && offer.lit === now.lit) {
      if (/^(?:no(?: thanks| thank you)?|not (?:now|yet|today)|maybe later|another time|let's stay here)$/.test(said))
        return { line: 'All right. We can leave that for later.' }
      if (!text.includes('?') && /^(?:yes|yeah|yep|sure|ok(?:ay)?|please do|go ahead|do it|let's go|let's do it|sounds good|i'd love that)(?: please| go ahead| do it| thanks)?$/.test(said))
        return { action: order(offer.plan, stage) }
    }

    if (discussing(text)) return 'conversation'
    const sight = stage.things[0].words[0]
    const plan = request(said, sight)
    if (plan) return StageState.get().ready ? { action: order(plan, stage) } : 'conversation'

    // An observation is a chance to offer help, never permission to act.
    if (!now.lit && /^(?:it(?:'s| is)|this place is) (?:getting |quite |too |a bit )?dark(?: in here| here)?$/.test(said))
      return { line: 'Shall I turn on the signal?' }
    if (now.lit && /^(?:it(?:'s| is)|the (?:lamp|signal) is) (?:a bit )?too bright(?: in here| here)?$/.test(said))
      return { line: 'Shall I turn off the signal?' }
    if (/^(?:i feel like|i could use) a (?:short )?(?:walk|stroll)$/.test(said))
      return { line: 'Shall we take a short walk?' }
    if (said === 'i wish i could see the ' + sight + ' better')
      return { line: 'Shall I show you the ' + sight + '?' }
  }
}
