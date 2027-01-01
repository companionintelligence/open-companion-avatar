import { studioEnabled } from './pocket/policy'
import { useImprovements } from './ensemble/useImprovements'
import { CastPanel } from './ensemble/CastPanel'
import { Ensemble, type Display } from './ensemble/ensemble'
import { source } from './ensemble/inference'
import { DioramaControls } from './DioramaControls'
import { useWorldStory } from './useWorldStory'
import { useTouchscreen } from './touch/useTouchscreen'
import { TouchControls } from './touch/TouchControls'
import { SceneConsole } from './SceneConsole'
import type { XRStore } from '@react-three/xr'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { ConversationMachine, toDisplayStatus } from '@ci-avatar/engine'

import {
  Viewport3D,
  isDiorama,
  keepScene,
  openScene,
  sceneFor,
  AvatarState,
  sceneVoice,
  visitStop, type VisitId,
  castFor,
  hasJourney,
  characterFor,
  characterName,
  MovePanel,
  Gallery,
  GalleryButton,
  GalleryState,
  RealRoomState,
  type RealRoomStatus,
  StageState,
  MuseumView,
  TouchDrive,
  direct,
  tourPlayback,
  resumeAudioGraph,
  AI_NOTICE,
  aiNoticeTold,
  aiNoticeDue,
  useJuneTalk,
  AvatarCaptionOverlay,
  AvatarStatusPill,
  ChatOverlay,
  ChatPanel,
  ReplyAnnouncer,
  LogoOverlay,
  ControlOverlay,
  OnboardingOverlay,
  MicrophoneNotice,
  SafetySheet,
  openSafety,
  microphoneProblem,
  type MicrophoneProblem,
  connectionTargetFor,
  isAtWork,
  useAgent,
  useMuseumGuide,
  hostedJune,
  useRememberedConnection,
  useResponsiveLayout,
  AppConfigState,
  type AppConfig,
  useAppConfig,
  defaultVadConfig,
  defaultSTTConfig,
  defaultLLMConfig,
  LLMSettingsState,
  STTSettingsState,
  TTSSettingsState,
  sceneConfig,
  useScreenAwake,
  type SceneActions,
  type SceneConfig,
  type ActivationState,
  setConversationStatus,
  AT_REST,
  turnEvents,
  wakeAudioOnFirstGesture,
  type AvatarConversationStatus,
  useMicrophoneConsent,
  usesPocketEars,
  ConsentSheet,
  CrisisHelp,
  useModelAnswers,
  pinched,
  reportDestination,
  ReportSheet,
  type ConversationMessage
} from '@ci-avatar/core'

import { chatHidesFace } from './lib/chatHidesFace'
import { rememberOnboarded, wasOnboarded } from './lib/onboardingFlag'
import { moveXREmulatorButton } from './moveXREmulatorButton'

/** Whether an open chat would lie across the avatar's face, as it does beside a phone's keyboard. */
const isLow = () => {
  const root = document.documentElement
  const view = window.visualViewport
  return chatHidesFace({
    width: root.clientWidth,
    // An iPhone's keyboard lies over the window, and what can be seen gets lower. So it does while somebody zooms in.
    height: view ? view.height * pinched(view) : root.clientHeight,
    clock: parseFloat(getComputedStyle(root).getPropertyValue('--clock')) || 0
  })
}
/** As the style sheets see it. */
const isUpright = () => window.matchMedia('(orientation: portrait)').matches

// Module-local: only `App` is imported from this file (see main.tsx).
const config = {
  vad: defaultVadConfig,
  stt: defaultSTTConfig,
  llm: defaultLLMConfig
}

export const App = () => {
  const { isMobile } = useResponsiveLayout()
  const touchscreen = useTouchscreen()

  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [portrait, setPortrait] = useState(isUpright)
  const [low, setLow] = useState(isLow)
  useEffect(() => {
    const resize = () => {
      setPortrait(isUpright())
      setLow(isLow())
    }
    window.addEventListener('resize', resize)
    // An iPhone's keyboard changes this one alone.
    window.visualViewport?.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      window.visualViewport?.removeEventListener('resize', resize)
    }
  }, [])

  const [scene] = useState(openScene)
  useEffect(() => {
    if (scene) keepScene(scene.id)
  }, [scene])
  // What the tab, a bookmark and a screen reader call the page. The usual scene goes by the name of the app.
  const named = scene && ![sceneConfig.environment, 'none'].includes(scene.id)
  const pageName = named ? `${scene.label} · Companion Avatar` : 'Companion Avatar'
  useEffect(() => {
    document.title = pageName
  }, [pageName])
  const [framing, setFraming] = useState<NonNullable<SceneConfig['bayFraming']>>('room')
  const world = isDiorama(scene?.id) ? scene.id : undefined
  // A scene with a host has a script, a console and a sound of its own.
  const tour = Boolean(scene?.guide)
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  const character = characterFor(selectedModel)
  const avatarName = characterName(selectedModel)
  const [moveOpen, setMoveOpen] = useState(false)
  const [{ open: galleryOpen }] = useSimpleStore(GalleryState)
  // In augmented reality the avatar stands in the visitor's own room, and nothing of the scene is there.
  const [room] = useSimpleStore(RealRoomState) as [RealRoomStatus, unknown]
  const inRoom = room.state !== 'off'
  // A host's console has the top of the page, so on a phone the chat stands on the message box.
  const dockTranscript = tour && isMobile && portrait && !galleryOpen
  const [xrStore, setXRStore] = useState<XRStore | null>(null)
  const [immersive, setImmersive] = useState(false)
  useEffect(() => {
    if (!xrStore) return
    setImmersive(!!xrStore.getState().session)
    return xrStore.subscribe((next, prev) => {
      if (next.session !== prev.session) setImmersive(!!next.session)
    })
  }, [xrStore])
  const appState = useAppConfig()
  // Phones start with the controls collapsed, so the voice status pill has room beside the Controls toggle. The
  // open control bar covers that corner at every width, so the pill hides while the bar is open. Once the user
  // toggles the bar, their choice wins over the default.
  const [controlsOverride, setControlsOverride] = useState<boolean | null>(null)
  const controlsOpen = controlsOverride ?? (!isMobile && !touchscreen && !tour && !world)
  // The strip of moves and the control bar have the same place on the page.
  const openControls = (open: boolean) => {
    setControlsOverride(open)
    if (open) setMoveOpen(false)
  }
  const openMoves = (open: boolean) => {
    setMoveOpen(open)
    if (open) setControlsOverride(false)
  }
  // A phone's gallery takes the place of the controls. When it closes, its own button is there to go back to.
  // Over the camera there is room only for the message box and the Move strip.
  useEffect(() => {
    if ((galleryOpen || inRoom) && isMobile) setControlsOverride(false)
  }, [galleryOpen, inRoom, isMobile])
  const [llmSettings] = useSimpleStore(LLMSettingsState)
  const [ttsSettings] = useSimpleStore(TTSSettingsState)
  const [sttSettings] = useSimpleStore(STTSettingsState)
  const [sceneActions, setSceneActions] = useState<SceneActions | null>(null)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const pocket = llmSettings.llm_provider === 'pocket'
  const story = useWorldStory(world, inRoom || galleryOpen || (showOnboarding && !appState.microphone), pocket)
  const cast = useMemo(() => scene && castFor(scene.id), [scene])
  const [activeCompany, setCompany] = useState<Ensemble>()
  // A joined cast can intercept a chat turn before the selected model sees it.
  // Detach it immediately when entering Pocket, even before cleanup runs.
  const company = pocket ? undefined : activeCompany
  const [performance, setPerformance] = useState<Display>()
  const [stage] = useSimpleStore(StageState)
  const [museum] = useSimpleStore(MuseumView)
  const meeting = performance?.meeting
  const visitor = meeting ? visitStop(meeting.source,meeting.log.step).visitor : undefined
  const outing=company?.away ? company?.location : undefined
  const touchKey = [scene?.id, selectedModel, company ? 'live' : 'solo', outing?.label, story.playback?.replay].join('/')
  const [duet, setDuet] = useState(false)
  const touch = useMemo(() => touchscreen ? new TouchDrive(
    company?.show ?? { since: 0, partner: cast?.people[1].model }
  ) : undefined, [touchscreen, company, cast])
  const driving = stage.ready && !immersive && !galleryOpen && !controlsOpen && !moveOpen && !showOnboarding && !inRoom &&
    !(museum.exhibit && museum.room === scene?.id) ? touch : undefined
  const playback = useMemo(() => company && story.playback
    ? { ...story.playback, exploring: true, paused: false, field: undefined, exchange: undefined, liveCast: company.show }
    : touch && story.playback ? { ...story.playback, touchCast: touch.cast } : story.playback, [company, story.playback, touch])
  // A local story partner needs a body, but no voice service or online session.
  const museumTour = useMuseumGuide(scene, selectedModel, avatarName ?? '', company, inRoom)
  const performers = company?.show ?? museumTour.show ?? (duet && !world ? driving?.cast : undefined)
  const finishes = useImprovements(scene?.id, performance?.life)
  const activeSceneConfig = useMemo(
    () => scene ? { ...sceneConfig, environment: scene.id, bayFraming: framing, diorama: playback, liveCast: performers, visitor, finishes, castMenu: performance && stage.ready ? company?.headset : undefined, outing, touch: driving } : sceneConfig,
    [scene, framing, playback, company, outing, performance, stage, driving, performers, visitor, finishes]
  )
  // Why voice input last failed to start, until the person dismisses it or tries again.
  const [micProblem, setMicProblem] = useState<MicrophoneProblem | null>(null)
  const [activationState, setActivationState] = useState<ActivationState>('unverified')
  // A relaunch no longer needs Check connection: the demo starts Demo-only, and a server checked
  // here before is checked again quietly (see useRememberedConnection).
  const localGuide = tour && llmSettings.llm_provider === 'proxy' && llmSettings.proxy_url === '/api/chat' && sttSettings.remote
  // Only the private museum server opts in. Verify its actual route before enabling questions.
  const museumGuide = Boolean(scene?.id.startsWith('museum-')) &&
    typeof document !== 'undefined' && !!document.querySelector('meta[name="avatar-live-museum"]')
  useRememberedConnection(llmSettings, setActivationState, localGuide || museumGuide || hostedJune() === 'live')
  // The WebXR emulator that comes with localhost puts its button over the logo. June's tour has no logo there, and its own
  // controls where the button would go.
  useEffect(() => (tour ? undefined : moveXREmulatorButton()), [tour])

  // The demo is the demo whatever the last check said: a check run on a server that was then not
  // saved must not relabel scripted replies.
  const sessionState: ActivationState = llmSettings.llm_provider === 'script' ? 'demo-only' : activationState

  const agentConfig = useMemo(
    () => ({
      ...config,
      // Live LLM config resolved from runtime /config.json + user overrides.
      llm: {
        ...llmSettings,
        activation_state: sessionState
      },
      // Live voice config, same precedence as the LLM: an appliance pointed at
      // its HeadTTS sidecar gets phoneme-accurate lip-sync with no rebuild.
      tts: sceneVoice(ttsSettings, selectedModel, scene?.host, llmSettings.llm_provider === 'script'),
      stt: sttSettings,
      autoSubmitEnabled: appState.autoSubmitEnabled,
      bargeInEnabled: appState.bargeInEnabled,
      vad: {
        ...config.vad,
        microphoneEnabled: appState.microphone
      }
    }),
    [scene, selectedModel, sessionState, appState.autoSubmitEnabled, appState.bargeInEnabled, appState.microphone, llmSettings, ttsSettings, sttSettings]
  )

  // In WKWebView even an empty utterance can block the UI while iOS starts
  // its speech service. Tours and native Pocket use Web Audio. Arm device speech
  // on the next gesture if the visitor switches to a synthesized voice.
  const browserVoice = location.protocol !== 'capacitor:' ||
    (!pocket && agentConfig.tts.mode === 'browser' && !agentConfig.tts.recordings)
  useEffect(() => wakeAudioOnFirstGesture({ browserVoice }), [browserVoice])

  // The mic is asked for only when voice input is turned on. When it cannot be had, the setting goes off,
  // so the Mic button does not read on while nothing is listening, and a notice says why. Turning it on
  // again retries; after a .wasm that did not load, only a reload does.
  const stopListeningBecause = (problem: MicrophoneProblem) => {
    AppConfigState.set((prev) => ({ ...prev, microphone: false }))
    setMicProblem(problem)
  }
  const agent = useAgent(agentConfig, {
    sceneGuide: museumTour.guide,
    onDemonstration: (text, reply) => company?.demonstrate(text, reply) ?? false,
    onWitnessLine: museumTour.onWitnessLine,
    castHere: () => !!company,
    castSpeaking: () => !!company?.speaking || museumTour.show?.speaking === 1,
    onCastInterrupt: () => company?.pause(),
    onCastTurn: (text, order, danger) => company?.hear(text, order, danger) ?? false,
    onStoryTurn: story.speak,
    onStageLine: line => !!company || story.narrate(line),
    onConversationOwnerChange: () => {
      AppConfigState.set((prev) => ({ ...prev, microphone: false }))
      setVoiceCaption('')
    },
    onMicUnavailable: (error) => stopListeningBecause(microphoneProblem(error)),
    onSpeechRecognitionDenied: stopListeningBecause
  })
  useEffect(() => {
    if (appState.microphone) setMicProblem(null)
  }, [appState.microphone])

  // In the apps the microphone turns on only once the person has allowed where its audio goes: their
  // server's transcription, or the system's speech recognition. iOS asks about its own recognizer with
  // its alert, so there the Mic turns on at once, with no sheet of ours first.
  const talk = useJuneTalk(
    localGuide && !appState.microphone && !showOnboarding && (activationState === 'chat-only' || activationState === 'memory-ready'),
    agent,
    sttSettings.pcm16 === true
  )
  const cancelTalk = talk?.cancel
  useEffect(() => {
    // Opening settings hides the tour controls. Never leave their microphone running.
    if (controlsOpen) cancelTalk?.()
  }, [controlsOpen, cancelTalk])
  const localMic = usesPocketEars(pocket)
  const { withVoiceConsent, cancelVoiceConsent } = useMicrophoneConsent(sttSettings.remote, agent.actions.stopVADListening, localMic)
  const initializeDetector = agent.actions.initializeVAD
  // The bundled detector can compile while the guide is idle. Controller.load
  // cannot request a stream. Only a later start after the mic tap can do so.
  useEffect(() => {
    if (!localMic || !stage.ready || showOnboarding || appState.microphone || document.hidden ||
        typeof window.requestIdleCallback !== 'function') return
    const idle = window.requestIdleCallback(() => {
      if (!document.hidden) initializeDetector()
    }, { timeout: 1500 })
    return () => window.cancelIdleCallback(idle)
  }, [localMic, stage.ready, showOnboarding, appState.microphone, initializeDetector])

  // Leave time for on-device recognition during setup and visitor speech.
  // The scene never paces immersive frames and the guide keeps full lip sync.
  // Speaking includes time spent generating and converting the first WAV.
  // Keep demand rendering through that gap, then yield to lip sync even if
  // more tokens are still arriving. Scene3D bypasses pacing in immersive XR.
  const preparingInput = localMic && appState.microphone &&
    (!agent.state.vadIsListening || agent.state.vadIsDetecting)
  const pocketWaiting = !(localMic && agent.services.tts.state.bufferPlaying) &&
    (preparingInput || (localMic && agent.state.ttsIsSpeaking) || (pocket && agent.state.llmThinking))

  const handleAppStateChange = useCallback((newAppState: AppConfig) => {
    if (newAppState.microphone && !appState.microphone) {
      withVoiceConsent(() => AppConfigState.set((prev) => ({ ...prev, microphone: true })))
      return
    }
    if (!newAppState.microphone) cancelVoiceConsent()
    AppConfigState.set(newAppState)
  }, [appState.microphone, withVoiceConsent, cancelVoiceConsent])

  /** Silences the avatar. On a tour it stops the tour too, or the next thing would bring the next words. */
  const stopAvatar = useCallback(() => {
    if (StageState.get().busy) direct({ do: 'stop' })
    agent.actions.stopSpeaking()
  }, [agent.actions])

  // A visitor can hear the complete introduction while looking around, before asking
  // their first question. A muted, stopped or superseded introduction never counts.
  const noticeVisit = useRef<symbol | undefined>(undefined)
  const voiceInputFree = !appState.microphone && (!talk || talk.stage === 'idle')
  useEffect(() => {
    return () => { noticeVisit.current = undefined }
  }, [scene?.id, selectedModel, sessionState, llmSettings, ttsSettings, company, inRoom, immersive, voiceInputFree])
  const introduce = () => {
    if (!aiNoticeDue() || agent.services.tts.actions.getQueueStatus().isProcessing) return
    const visit = Symbol()
    noticeVisit.current = visit
    void resumeAudioGraph().catch(() => {})
    void agent.services.tts.actions.speak(AI_NOTICE, undefined, () => {
      if (visit === noticeVisit.current && !document.hidden) aiNoticeTold()
    })
  }

  const meetGuide = () => { if (voiceInputFree) introduce() }

  // A tap explicitly starts an offline conversation. Speak the introduction
  // while Android prepares dictation. Only completed, audible playback counts.
  // Keep the normal first-answer notice on interruption or a failed start.
  const wasListening = useRef(false)
  useEffect(() => {
    const starting = appState.microphone && !wasListening.current
    wasListening.current = appState.microphone
    if (starting && localMic && !showOnboarding && !company && !document.hidden &&
        (!talk || talk.stage === 'idle') && !agent.state.llmThinking && !agent.state.ttsIsSpeaking) {
      introduce()
    }
  })

  // The visitor has entered an immersive visit and can hear the introduction
  // while looking around. Keep the first-turn notice due if playback fails,
  // is interrupted or the session exits before the entire line has played.
  const introducedSession = useRef<XRSession | undefined>(undefined)
  useEffect(() => {
    const state = xrStore?.getState()
    if (!immersive || !state?.session) {
      introducedSession.current = undefined
      return
    }
    if (introducedSession.current === state.session) return
    // Entering AR stops the old scene's audio. Wait for the visitor to place
    // the guide, then introduce it once, even if tracking is lost and restored.
    if (state.mode === 'immersive-ar' && room.state !== 'here') return
    introducedSession.current = state.session
    if (pocket && !showOnboarding && !company && !agent.state.llmThinking &&
        !document.hidden && state.session.visibilityState !== 'hidden') meetGuide()
  })

  const engine = llmSettings.llm_provider === 'mlc' ? agent.services.llm.state.engine : null
  const startCast = (watching: boolean | 'handoff', arrival?: {source: VisitId; step:number}) => {
    if (pocket || !scene || !hasJourney(scene) || !cast || (watching !== 'handoff' && !source(engine)) || !stage.ready || company) return
    stopAvatar()
    openControls(false)
    openMoves(false)
    if (world) story.explore()
    const active = new Ensemble(scene, cast, agent, engine, setPerformance, watching === 'handoff')
    setCompany(active)
    active.start(watching === true, arrival)
  }
  const leaveCast = () => {
    company?.close()
    setCompany(undefined)
    setPerformance(undefined)
    if (world) story.restart()
  }
  useEffect(() => {
    if (!company) return
    const hide = () => { if (document.hidden) company.pause() }
    document.addEventListener('visibilitychange',hide)
    return () => {
      document.removeEventListener('visibilitychange',hide)
      company.close()
    }
  }, [company])
  useEffect(() => {
    if (activeCompany && (pocket || galleryOpen || controlsOpen || inRoom || moveOpen)) {
      activeCompany.close()
      setCompany(undefined)
      setPerformance(undefined)
    }
  }, [activeCompany, pocket, galleryOpen, controlsOpen, inRoom, moveOpen])

  // The reply being reported. It stops being spoken while the sheet is open.
  const [reportingId, setReportingId] = useState<string | null>(null)
  const reporting = reportingId ? agent.services.conversation.actions.getMessagebyId(reportingId) : undefined
  const handleReport = useCallback(
    (message: ConversationMessage) => {
      stopAvatar()
      setReportingId(message.id)
    },
    [stopAvatar]
  )

  const modelAnswers = useModelAnswers()
  const [voiceStatus, setVoiceStatus] = useState<AvatarConversationStatus>('idle')
  const [voiceCaption, setVoiceCaption] = useState('')
  const [voiceAnalyser, setVoiceAnalyser] = useState<AnalyserNode | undefined>(undefined)
  // The microphone counts for as long as it is on, also when nobody speaks, since a phone that locks itself stops listening.
  useScreenAwake(appState.microphone || isAtWork(agent.state))

  const lastReply = agent.state.messages.length
    ? agent.services.conversation.actions.getMessagebyId(agent.state.messages[agent.state.messages.length - 1])
    : null
  // Its words go from the picture when another avatar takes over. The chat still has them.
  const guestReply = lastReply?.by && lastReply.by === museumTour.invitation?.name && museumTour.invitation.invited
  const standing = tour && lastReply && !lastReply.isUser && !lastReply.reported &&
    (lastReply.by === avatarName || guestReply) ? lastReply.text : ''

  /**
   * The conversation's declared state machine.
   *
   * The polling below is a SENSOR — it reads whether TTS is producing audio,
   * whether the LLM is in flight, whether a mic is open. `turnEvents` makes
   * EVENTS of that and the machine decides.
   */
  const machineRef = useRef(new ConversationMachine())
  const sensedRef = useRef(AT_REST)

  // TTS uses refs for frame-rate-sensitive state, so poll the small presentation
  // surface instead of forcing the render loop to become React stateful.
  useEffect(() => {
    const updateVoiceSurface = () => {
      const speechInfo = agent.services.tts.actions.getCurrentSpeechInfo()

      // Edges, not levels: the machine wants "audio started", not "audio is on".
      const machine = machineRef.current
      const sensed = {
        listening: talk?.stage === 'recording' || agent.state.vadIsListening || agent.state.sttIsListening,
        thinking: agent.state.llmThinking,
        speaking: Boolean(speechInfo.text),
        queued: agent.services.tts.actions.getQueueStatus().isProcessing,
        turn: agent.services.llm.state._latest_interrupt
      }
      for (const event of turnEvents(sensedRef.current, sensed)) machine.send(event)
      sensedRef.current = sensed

      // `loading` is a model-download concern, not a conversational state, so it
      // sits outside the machine and simply outranks it in presentation.
      const status = agent.state.llmLoading ? 'loading' : toDisplayStatus(machine.current)
      setVoiceStatus(status)
      setConversationStatus(status)
      setVoiceAnalyser(agent.services.tts.actions.getAnalyser())
      // In a silence between two sentences the last one stays.
      setVoiceCaption((shown) =>
        status === 'speaking' ? speechInfo.text || shown : status === 'listening' ? agent.state.currentTranscript : ''
      )
    }
    updateVoiceSurface()
    const timer = window.setInterval(updateVoiceSurface, 100)
    return () => window.clearInterval(timer)
  }, [
    agent.services.llm.state._latest_interrupt,
    agent.services.tts.actions,
    agent.state.currentTranscript,
    agent.state.llmLoading,
    agent.state.llmThinking,
    agent.state.sttIsListening,
    agent.state.vadIsListening,
    talk?.stage
  ])

  useEffect(() => {
    if (!wasOnboarded()) {
      setShowOnboarding(true)
    }
  }, [])

  const visitorSpeaks = voiceStatus === 'listening' && Boolean(voiceCaption)
  const handleContinue = useCallback(() => {
    setShowOnboarding(false)
    // Closing the card must not undo a check: onboarding has its own Check connection button, and a
    // session it verified used to drop back to Unverified here.
    setActivationState((current) =>
      current === 'unverified' && llmSettings.llm_provider === 'script' ? 'demo-only' : current
    )
    rememberOnboarded()
  }, [llmSettings.llm_provider])

  return (
    <div className={galleryOpen ? 'app-container with-gallery' : 'app-container'}>
      {/* From the top left to the bottom right, which is the way the Tab key goes. Where everything stands on each page is
          in the core's globals.css. */}
      <main className={controlsOpen ? 'viewport-container controls-open' : 'viewport-container'}>
        <h1 className="visually-hidden">{pageName}</h1>
        <ReplyAnnouncer characterName={avatarName} conversation={agent.services.conversation.state} />
        <Viewport3D
          androidPocket={localMic}
          pocketWaiting={pocketWaiting}
          talk={talk}
          sceneConfig={activeSceneConfig}
          visemeService={agent.services.visemes}
          emoteService={agent.services.emotes}
          animationService={agent.services.animations}
          ttsService={agent.services.tts}
          setXRStore={setXRStore}
          onSceneActionsReady={setSceneActions}
        />
        {scene && driving && <TouchControls key={touchKey} drive={driving} scene={outing ?? scene}
          name={avatarName || 'Companion'} cast={cast} company={company}
          duet={duet} setDuet={!world && !company && cast?.people[1].model ? setDuet : undefined}
          explore={world && !company && !story.exploring ? story.explore : undefined} />}
        {!pocket && cast && !galleryOpen && !inRoom && !showOnboarding && !moveOpen && (!controlsOpen || (!tour && !world)) && (
          <CastPanel id={scene?.id} xr={xrStore} cast={cast} company={company} state={performance} room={!tour && !world}
            source={source(engine)} loading={!stage.ready || agent.state.llmLoading} start={startCast} leave={leaveCast} />
        )}
        {!company && (scene && tour ? !controlsOpen && <SceneConsole
          scene={scene}
          guest={museumTour.invitation}
          introduce={(museumGuide || hostedJune() === 'live') && modelAnswers && aiNoticeDue() &&
            agentConfig.tts.mode === 'headtts' && voiceInputFree && !showOnboarding && !inRoom &&
            !agent.state.llmThinking && !agent.state.llmLoading ? meetGuide : undefined}
          stop={stopAvatar}
          host={avatarName ?? 'Your guide'}
          framing={framing}
          onFramingChange={setFraming}
          talk={talk}
          scripted={llmSettings.llm_provider === 'script'}
          talking={voiceStatus === 'speaking'}
          playback={tourPlayback(
            { state: agent.state, actions: { ...agent.actions, stopSpeaking: stopAvatar } },
            lastReply,
            agentConfig.tts.recordings && !appState.microphone && !showOnboarding && !reportingId ? character : undefined
          )}
          ask={agent.actions.submitMessage} /> : !world && <LogoOverlay />)}
        {world && !company && !galleryOpen && !controlsOpen && !moveOpen && !inRoom && !showOnboarding && (
          <DioramaControls id={world} story={story} showDialogue={!transcriptOpen && !voiceCaption}
            join={() => { agent.actions.stopSpeaking(); story.participate() }} />
        )}
        <div className="transcript">
          <ChatPanel
            characterName={avatarName}
            startCollapsed={tour || !!world || !!touch}
            roomGuide={scene && !company && !inRoom && !immersive && !galleryOpen && !showOnboarding ? {
              sceneId: scene.id,
              ask: (question, id) => agent.actions.submitMessage(question, undefined, id)
            } : undefined}
            // Beside a gallery or a keyboard the chat would cover the avatar.
            makeRoom={galleryOpen || !!company}
            low={low}
            dockAboveInput={dockTranscript}
            onVisibilityChange={setTranscriptOpen}
            messages={agent.state.messages.map((id) => 
              agent.services.conversation.actions.getMessagebyId(id)
            )}
            activationState={sessionState}
            onReport={handleReport}
          />
        </div>
        <div className="composer">
          <ChatOverlay config={appState} agent={agent} />
        </div>
        <div className="controls">
          <ControlOverlay
            config={appState}
            handleAppStateChange={handleAppStateChange}
            agent={agent}
            xrStore={xrStore}
            sceneActions={sceneActions}
            activationState={activationState}
            controlsOpen={controlsOpen}
            onControlsOpenChange={openControls}
            onActivationStateChange={setActivationState}
          />
        </div>
        <AvatarStatusPill
          status={voiceStatus}
          analyser={voiceAnalyser}
          // The notice says why. The recognizer also rests while the avatar speaks and may not be interrupted.
          micError={micProblem && 'Voice input is off'}
          showWaveform={!isMobile}
          style={controlsOpen ? { display: 'none' } : {
            left: 'var(--pill-left)',
            right: 'var(--pill-right)',
            bottom: 'var(--pill-bottom)',
            maxWidth: 'var(--pill-width)'
          }}
          // The pill and its Stop turn the same setting as the Mic button, so the button never reads
          // off while the microphone is open, or on after Stop.
          onPillClick={() =>
            withVoiceConsent(() => {
              AppConfigState.set((prev) => ({ ...prev, microphone: true }))
              agent.actions.toggleMicrophone(true)
              agent.actions.startVADListening()
            })
          }
          onStopClick={() => {
            company?.pause()
            talk?.cancel()
            cancelVoiceConsent()
            AppConfigState.set((prev) => ({ ...prev, microphone: false }))
            stopAvatar()
            agent.actions.stopVADListening()
            agent.actions.toggleMicrophone(false)
          }}
        />
        <div className="captions" aria-hidden>
          <AvatarCaptionOverlay
            characterName={guestReply && !voiceCaption ? lastReply?.by : avatarName}
            // A phone has room for the chat or the caption, and both say the same. What the visitor is just saying is only here.
            visible={visitorSpeaks || (!company && !(isMobile && transcriptOpen && !galleryOpen))}
            text={voiceCaption || (controlsOpen ? '' : standing)}
            speaker={visitorSpeaks ? 'user' : 'avatar'}
            style={{ bottom: 'var(--caption-bottom)', width: 'var(--caption-width)', boxSizing: 'border-box' }}
          />
        </div>
        {!(isMobile && controlsOpen) && (
          <MovePanel
            name={avatarName}
            stage={inRoom ? room.stage : (outing??sceneFor(scene?.id)).stage}
            open={moveOpen}
            onOpenChange={openMoves}
          />
        )}
        {!(isMobile && controlsOpen) && <GalleryButton />}
        <OnboardingOverlay
          isOpen={showOnboarding && !appState.microphone}
          onContinue={handleContinue}
          activationState={sessionState}
          llmProvider={llmSettings.llm_provider}
          llmTarget={connectionTargetFor(llmSettings)}
          onActivationStateChange={setActivationState}
        />
        {reporting && (
          <ReportSheet
            key={reporting.id}
            reply={reporting.text}
            destination={reportDestination(llmSettings)}
            serverTakesNoReports={llmSettings.llm_provider === 'ollama' || llmSettings.llm_provider === 'openai'}
            onHide={() => agent.services.conversation.actions.markReported(reporting.id)}
            onClose={() => setReportingId(null)}
          />
        )}
        <MicrophoneNotice problem={micProblem} onDismiss={() => setMicProblem(null)} />
        <CrisisHelp onAllNumbers={openSafety} />
        <SafetySheet characterName={avatarName} scripted={!modelAnswers} />
        <ConsentSheet generatedNotice={modelAnswers} />
      </main>
      <Gallery
        duet
        pocket={studioEnabled}
        name={avatarName}
        scene={sceneFor(scene?.id)}
        scripted={llmSettings.llm_provider === 'script'}
        voice={agentConfig.tts}
        agent={agent}
      />
    </div>
  )
}
