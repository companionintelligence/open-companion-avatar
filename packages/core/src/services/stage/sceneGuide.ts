import { hear } from '@ci-avatar/engine/walk'
import { createSceneInteraction, type SceneCompany, type SceneReceipt } from './sceneInteraction'
import { director } from './stageService'

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const demonstrative = /^(?:this|that|it|this one|that one|this machine|that machine)$/
const negative =
  /^(?:no )?(?:dont|do not|never|cancel) (?:please )?(?:start|touch|switch|turn|operate|run|use|demonstrate|wind|activate)\b/
const nameOf = (s: string) => s.replace(/^(?:the|this|that) /, '')

export type GuideAnswer = { line: string; receipt?: SceneReceipt; speaker?: string }
export type SceneGuide = ReturnType<typeof createSceneGuide>

/** Called only with final visitor input. A model's answer can never authorize a demonstration. */
export function createSceneGuide(
  readScene: () => string,
  people: () => SceneCompany,
  focus?: () => string | undefined
) {
  const session = createSceneInteraction(readScene, people, focus)
  let next = 0
  const answer = (line: string, speaker?: string) => Promise.resolve<GuideAnswer>({ line, speaker })

  function respond(text: string): Promise<GuideAnswer | undefined> | undefined {
    const { actor } = people()
    const prefix = words(actor.name) + ' '
    if (text.length > 512) return
    const raw = words(text).replace(/^(?:hey|please) /, '')
    const said = (raw.startsWith(prefix) ? raw.slice(prefix.length) : raw)
      .replace(/^(?:(?:could|can|would) you |please )+/, '')
      .replace(/ please$/, '')
    if (!said || !actor.name) return
    if (negative.test(said)) {
      session.cancel()
      return answer('I’ll leave it alone.')
    }
    const memory = /^(?:(\w+) )?what did you (?:see|witness|just see|just do|do)$/.exec(said)
    const demonstration =
      /^(?:show (\w+) how (?:to (?:start|use|run|operate|turn on) (.+)|(.+) works)|demonstrate (.+?)(?: to (\w+))?)$/.exec(
        said
      )
    const view = session.observe()
    if (view.tracking !== 'authored') return
    const guests = view.guests
    const recipient = (who: string) =>
      guests.filter((g) => words(g.name) === who || who === g.pronoun || who === 'them' || who === 'guest')
    if (memory) {
      const listeners = memory[1] ? recipient(memory[1]) : []
      if (memory[1] && listeners.length !== 1) return answer('Who should I ask? Choose one guest in this room.')
      const witness = listeners[0]
      const receipt = session.recall(witness?.id ?? actor.id)
      return answer(
        receipt?.fact
          ? (witness ? 'I saw it. ' : '') + receipt.fact
          : witness
            ? 'I didn’t see a demonstration here.'
            : 'I haven’t demonstrated anything in this room yet.',
        witness?.name
      )
    }
    let to = 'visitor'
    let command: string
    if (demonstration) {
      const who = demonstration[1] ?? demonstration[5] ?? 'me'
      if (who !== 'me' && who !== 'us') {
        const choices = recipient(who)
        if (choices.length !== 1)
          return answer(
            choices.length > 1
              ? 'Who should I show? Say the name of one guest.'
              : 'I can’t see that guest. Invite them into the room first.'
          )
        to = choices[0].id
      }
      const target = demonstration[2] ?? demonstration[3] ?? demonstration[4]
      const matches = view.objects.filter((t) =>
        demonstrative.test(target)
          ? t.pointed
          : [t.label, ...(director.item(t.id)?.words ?? [])].some((w) => words(w) === nameOf(target))
      )
      if (matches.length !== 1) return answer('Which exhibit? Point to one or say its name.')
      const item = matches[0]
      if (item.active === true)
        return answer(
          'The ' +
            item.label.toLowerCase() +
            ' is already running. ' +
            (director.item(item.id)?.use?.line ?? '')
        )
      if (item.active === undefined && demonstration[2])
        return answer('I can point that one out, but it has no working switch.')
      command = (item.active === false ? 'use-' : 'show-') + item.id
    } else {
      // Keep compound orders, questions, gestures and emergency stops on the ordinary route.
      if (!view.ready) return
      const parsed = hear(text, director.vocabulary(actor.name))
      if (parsed.actions.length !== 1 || parsed.question) return
      const [a] = parsed.actions
      if (a.do === 'use') {
        const thing = view.objects.find((t) => t.id === a.what)
        if (!thing || (a.on !== undefined && thing.active === a.on)) return
        command = 'use-' + a.what
      } else if (a.do === 'fetch' && (!a.to || director.carrying === a.what)) {
        command = a.to ? 'place-' + a.to : 'grab-' + a.what
      } else if (a.do === 'show' && !a.ask) command = 'show-' + a.what
      else return
    }
    if (!view.commands.includes(command))
      return answer(view.busy ? 'I’m still moving. Say stop to interrupt me.' : 'I can’t do that here.')
    const id = 'guide-' + ++next
    const reply = session.perform({
      visit: view.visit,
      revision: view.revision,
      command,
      turnId: id,
      requestId: id,
      actor: view.actor,
      recipient: to
    })
    return reply?.then((receipt) => {
      if (receipt.status === 'cancelled' || session.observe().visit !== view.visit) return
      if (receipt.status !== 'completed')
        return {
          receipt,
          line:
            receipt.status === 'failed'
              ? 'I couldn’t reach it safely. Please choose the exhibit again.'
              : 'Something changed. Please choose the exhibit again.'
        }
      const guest = guests.find((g) => g.id === to)
      const line = receipt.line ?? ''
      // Keep the recorded explanation intact. A separate greeting can use the guest's name.
      return { receipt, line: guest ? guest.name + ', take a look. ' + line : line }
    })
  }
  return { respond, cancel: session.cancel, forget: session.forget }
}
