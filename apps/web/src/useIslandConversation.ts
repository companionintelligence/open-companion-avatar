import { useCallback, useEffect, useRef, useState } from 'react'
import { improvise, localExchange, type DioramaId, type Exchange, type StoryLine } from '@ci-avatar/core'

/** A scene owns a short, ephemeral conversation. Entering a new scene, replay
 * and leaving all cancel pending generation and discard just this history. */
export function useIslandConversation(id: DioramaId | undefined, line: StoryLine | undefined, localOnly = false) {
  const studio = !localOnly && !!document.querySelector('meta[name="island-studio"][content="local"]')
  const [joined, setJoined] = useState(false)
  const [exchange, setExchange] = useState<Exchange>()
  const [offline, setOffline] = useState(!studio)
  const session = useRef({ serial: 0, history: '', prior: '', controller: new AbortController() })

  const leave = useCallback(() => {
    const state = session.current
    state.controller.abort()
    state.prior = state.history = ''
    setJoined(false)
    setExchange(undefined)
  }, [])
  // A new reply source cannot continue a studio request or inherit private dialogue.
  useEffect(() => {
    leave()
    setOffline(!studio)
  }, [leave, studio])
  useEffect(() => {
    const state = session.current
    return () => { state.controller.abort() }
  }, [])

  const turn = useCallback((visitor: string, epilogue = false) => {
    if (!id) return
    const state = session.current
    state.controller.abort()
    const controller = state.controller = new AbortController()
    const serial = ++state.serial
    const index = line?.id === id ? line.index : 0
    const respond = (parts: Exchange['parts'], fallback: boolean) => {
      if (state.controller !== controller || state.serial !== serial) return
      setOffline(fallback)
      state.prior = parts[0].cue
      if (studio) state.history = [state.history, 'Visitor: ' + visitor, ...parts.map(p => p.who + ': ' + p.words)].join('\n').slice(-850)
      setExchange({ id, parts, visitor, serial })
    }
    const prompt = epilogue ? 'The scene has ended. Talk to each other about what happens next, with a fresh detail.' : visitor
    const local = () => respond(localExchange(id, epilogue ? 'next' : visitor, index, serial, state.prior), true)
    if (!studio) return local()
    if (!prompt) return respond(localExchange(id, visitor, index, serial, state.prior), false)
    setExchange({ id, parts: [], visitor, serial })
    const timer = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort()
        local()
      }
    }, 13000)
    void improvise(id, prompt, index, state.history, controller.signal).then(parts => {
      if (!controller.signal.aborted) respond(parts, false)
    }).catch(() => {
      if (!controller.signal.aborted) local()
    }).finally(() => clearTimeout(timer))
  }, [id, line, studio])
  const complete = useCallback((serial: number) => {
    setExchange(prev => prev?.serial === serial ? undefined : prev)
  }, [])
  const epilogue = useCallback(() => {
    if (joined && !exchange) turn('', true)
  }, [joined, exchange, turn])
  return { joined, exchange, offline, leave, complete, turn, epilogue,
    join: () => { setJoined(true); turn('') } }
}
