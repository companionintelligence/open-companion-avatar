import { awaitingPortrait, restoreAtLaunch } from './studio/portrait/device'
import { StudioPerformance, StudioPortrait, type Performance as StudioRole } from '@ci-avatar/core/services/studio'
import { useImprovements } from './ensemble/useImprovements'
import { CastPanel } from './ensemble/CastPanel'
import { Ensemble, type Display } from './ensemble/ensemble'
import { source } from './ensemble/inference'
import { DioramaControls } from './DioramaControls'
import { useWorldStory } from './useWorldStory'
import { useTouchscreen } from './touch/useTouchscreen'
import { TouchControls } from './touch/TouchControls'
import { useLocusConversation } from './useLocusConversation'
import { SceneConsole } from './SceneConsole'
import type { XRStore } from '@react-three/xr'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSimpleStore } from '@hexafield/simple-store/react'
import { ConversationMachine, toDisplayStatus } from '@ci-avatar/engine'

import {
  Viewport3D,
  JUNE,
  isDiorama,
  keepScene,
  openScene,
  sceneFor,
  AvatarState,
  sceneVoice,
  castVoice,
  visitStop, type VisitId,
  castFor,
  hasJourney,
  characterFor,
  characterName,
  MovePanel,
  Gallery,
  GalleryButton,
  LocusStatus,
  GalleryState,
  closeGallery,
  RealRoomState,
  type RealRoomStatus,
  StageState,
  MuseumView,
  TouchDrive,
  direct,
  tourPlayback,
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
  VoiceNotice,
  SafetySheet,
  openSafety,
  microphoneProblem,
  type MicrophoneProblem,
  canTranscribe,
  connectionTargetFor,
  isAtWork,
  useAgent,
  hostedJune,
  useRememberedConnection,
  useResponsiveLayout,
  AppConfigState,
  type AppConfig,
  useAppConfig,
  useBack,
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
  askConsent,
  consentApplies,
  ConsentSheet,
  CrisisHelp,
  useModelAnswers,
  useVoiceBlocked,
  voiceDestination,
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

const loadStudio = () => import('./studio/Studio')
const Studio = lazy(loadStudio)
// A direct Studio entry can fetch its editor while onboarding is visible.
if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('studio') === '1') {
  void loadStudio().catch(() => {})
}

export const App = () => {
  const [editing, setEditing] = useState(() => new URLSearchParams(location.search).get('studio') === '1')
  const [preview, setPreview] = useState<StudioRole>()
  const [studioDetail, setStudioDetail] = useState(false)
  const [crop, setCrop] = useState<'full' | 'head' | 'upper'>(restoreAtLaunch ? 'head' : 'upper')
  const [{current: savedRole}] = useSimpleStore(StudioPerformance)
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
    // Studio is a preview. Remembering the background room here changes the
    // shortcut URL and makes a previously selected guide reopen as its host.
    if (scene && !scene.locus && new URLSearchParams(location.search).get('studio') !== '1') keepScene(scene.id)
  }, [scene])
  // What the tab, a bookmark and a screen reader call the page. The usual scene goes by the name of the app.
  const named = scene && (scene.locus || ![sceneConfig.environment, 'none'].includes(scene.id))
  const pageName = named ? `${scene.label} · Companion Avatar` : 'Companion Avatar'
  useEffect(() => {
    document.title = pageName
  }, [pageName])
  const [framing, setFraming] = useState<NonNullable<SceneConfig['bayFraming']>>('room')
  const world = isDiorama(scene?.id) ? scene.id : undefined
  // A scene with a host has a script, a console and a sound of its own.
  const tour = Boolean(scene?.guide)
  const [{ selectedModel }] = useSimpleStore(AvatarState)
  const liveRole = savedRole?.character.source === selectedModel ? savedRole : undefined
  const actor = editing ? preview : liveRole
  useEffect(() => {
    if (!editing && savedRole && !liveRole) StudioPerformance.set({})
  }, [editing, savedRole, liveRole])
  useEffect(() => {
    if (editing) return
    const portrait = StudioPortrait.get().current
    if (portrait && portrait.source !== selectedModel) {
      StudioPortrait.set({})
      portrait.release()
    }
  }, [editing, selectedModel])
  const character = liveRole?.character ?? characterFor(selectedModel)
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
  const [showOnboarding, setShowOnboarding] = useState(() => !wasOnboarded())
  const story = useWorldStory(world, inRoom || galleryOpen || (showOnboarding && !appState.microphone))
  const cast = useMemo(() => scene && !scene.locus ? castFor(scene.id) : undefined, [scene])
  const [company, setCompany] = useState<Ensemble>()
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
  const performers = company?.show ?? (duet && !world ? driving?.cast : undefined)
  const finishes = useImprovements(scene?.id, performance?.life)
  const studio = editing && !showOnboarding && !immersive && !inRoom && !company
  // The first-run card still gates the editor. Mount the intended room behind
  // it once instead of compiling an unused tour and switching on Continue.
  const studioRoom = studio || (editing && showOnboarding && !immersive && !inRoom && !company)
  // If the last guide used another body, wait for Studio's initial choice
  // before mounting the canvas. Avoid decoding and compiling a discarded rig.
  const waitForJune = studio && !preview && awaitingPortrait() && selectedModel !== JUNE
  const activeSceneConfig = useMemo(
    () => studioRoom
      ? { ...sceneConfig, environment: 'datacenter-1970s' as const, bayFraming: crop, studioDetail, lightingPreset: preview?.light }
      : scene ? { ...sceneConfig, lightingPreset: liveRole?.light, environment: scene.id, locus: scene.locus, far: scene.locus ? 2400 : sceneConfig.far, bayFraming: framing, diorama: playback, liveCast: performers, visitor, finishes, castMenu: performance && stage.ready ? company?.headset : undefined, outing, touch: driving } : liveRole ? { ...sceneConfig, lightingPreset: liveRole.light } : sceneConfig,
    [studioRoom, crop, studioDetail, preview?.light, liveRole, scene, framing, playback, company, outing, performance, stage, driving, performers, visitor, finishes]
  )
  // Why voice input last failed, until the person dismisses it or tries again.
  const [micProblem, setMicProblem] = useState<MicrophoneProblem | null>(null)
  // Set when a reply could not be heard, as in the Android app. The visitor is told once in a visit.
  const [voiceless, setVoiceless] = useState<'told' | 'known'>()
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
      tts: actor ? castVoice({
        ...ttsSettings, voice: '', recordings: undefined,
        pocketTts: ttsSettings.pocketTts && { ...ttsSettings.pocketTts, voice: '' }
      }, actor.character, false) : sceneVoice(ttsSettings, selectedModel, scene?.host, llmSettings.llm_provider === 'script', scene?.locus),
      stt: sttSettings,
      autoSubmitEnabled: appState.autoSubmitEnabled,
      bargeInEnabled: appState.bargeInEnabled,
      vad: {
        ...config.vad,
        microphoneEnabled: !studio && appState.microphone
      }
    }),
    [actor, studio, scene, selectedModel, sessionState, appState.autoSubmitEnabled, appState.bargeInEnabled, appState.microphone, llmSettings, ttsSettings, sttSettings]
  )

  // A Studio preview swaps the recorded tour for a browser voice. Starting
  // speech for an unrelated tap (e.g. choosing a portrait) can block WKWebView.
  // Web Audio remains available, and the explicit sample button speaks directly.
  const browserVoice = location.protocol !== 'capacitor:' ||
    (!studio && agentConfig.tts.mode === 'browser' && !agentConfig.tts.recordings)
  const conversationOnly = location.protocol === 'capacitor:' && !!actor
  useEffect(() => wakeAudioOnFirstGesture({ browserVoice, conversationOnly }), [browserVoice, conversationOnly])

  // The mic is asked for only when voice input is turned on. When it cannot be had, the setting goes off,
  // so the Mic button does not read on while nothing is listening, and a notice says why. Turning it on
  // again retries; after a .wasm that did not load, only a reload does.
  const stopListeningBecause = useCallback((problem: MicrophoneProblem) => {
    AppConfigState.set((prev) => ({ ...prev, microphone: false }))
    setMicProblem(problem)
  }, [])
  const agent = useAgent(agentConfig, {
    castHere: () => !!company,
    castSpeaking: () => !!company?.speaking,
    onCastInterrupt: () => company?.pause(),
    onCastTurn: (text, order, danger) => company?.hear(text, order, danger) ?? false,
    onStoryTurn: story.speak,
    // A movement audition may point at an exhibit. Its narration must stay out of chat.
    onStageLine: line => studio || !!company || story.narrate(line),
    onConversationOwnerChange: () => {
      company?.close()
      setCompany(undefined)
      setPerformance(undefined)
      AppConfigState.set((prev) => ({ ...prev, microphone: false }))
      setVoiceCaption('')
    },
    onNoDeviceVoice: () => setVoiceless((now) => now ?? 'told'),
    onMicUnavailable: (error) => stopListeningBecause(microphoneProblem(error)),
    onSpeechRecognitionDenied: stopListeningBecause,
    onTranscriptionFailed: () => setMicProblem('unheard'),
    // Words from before the lost ones may still arrive, and so may the reply to them. Neither ends the notice.
    onNextInput: () => setMicProblem((problem) => (problem === 'unheard' ? null : problem))
  })
  const guide = useLocusConversation(
    !studio && !inRoom && !showOnboarding && llmSettings.llm_provider === 'script' ? scene?.locus : undefined,
    selectedModel, agent.actions
  )
  useEffect(() => {
    if (appState.microphone) setMicProblem(null)
  }, [appState.microphone])

  // In the apps the microphone turns on only once the person has allowed where its audio goes: their
  // server's transcription, or the system's speech recognition. iOS asks about its own recognizer with
  // its alert, so there the Mic turns on at once, with no sheet of ours first.
  const talk = useJuneTalk(
    localGuide && !studio && !appState.microphone && !showOnboarding && (activationState === 'chat-only' || activationState === 'memory-ready'),
    agent,
    sttSettings.pcm16 === true
  )
  const cancelTalk = talk?.cancel
  useEffect(() => {
    // Opening settings hides the tour controls. Never leave their microphone running.
    if (controlsOpen) cancelTalk?.()
  }, [controlsOpen, cancelTalk])
  const voiceBlocked = useVoiceBlocked(sttSettings.remote)
  const withVoiceConsent = useCallback(
    (turnOn: () => void) => {
      if (!canTranscribe(sttSettings.remote)) {
        stopListeningBecause('unsupported')
        return
      }
      if (!consentApplies()) {
        turnOn()
        return
      }
      void askConsent(voiceDestination(sttSettings.remote), 'audio').then((allowed) => {
        if (allowed) turnOn()
      })
    },
    [sttSettings.remote, stopListeningBecause]
  )
  // Withdrawn in Settings: the microphone goes off.
  useEffect(() => {
    if (voiceBlocked && appState.microphone) AppConfigState.set((prev) => ({ ...prev, microphone: false }))
  }, [voiceBlocked, appState.microphone])

  const handleAppStateChange = useCallback((newAppState: AppConfig) => {
    if (newAppState.microphone && !appState.microphone) {
      withVoiceConsent(() => AppConfigState.set((prev) => ({ ...prev, microphone: true })))
      return
    }
    AppConfigState.set(newAppState)
  }, [appState.microphone, withVoiceConsent])

  /** Silences the avatar. On a tour it stops the tour too, or the next thing would bring the next words. */
  const stopAvatar = useCallback(() => {
    if (StageState.get().busy) direct({ do: 'stop' })
    agent.actions.stopSpeaking()
  }, [agent.actions])

  const engine = llmSettings.llm_provider === 'mlc' ? agent.services.llm.state.engine : null
  const startCast = (watching: boolean | 'handoff', arrival?: {source: VisitId; step:number}, remember = false) => {
    if (!scene || !hasJourney(scene) || !cast || (watching !== 'handoff' && !source(engine)) || !stage.ready || company) return
    stopAvatar()
    openControls(false)
    openMoves(false)
    if (world) story.explore()
    const active = new Ensemble(scene, cast, agent, engine, setPerformance, watching === 'handoff', remember)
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
    if (company && (galleryOpen || controlsOpen || inRoom || moveOpen)) {
      company.close()
      setCompany(undefined)
      setPerformance(undefined)
    }
  }, [company, galleryOpen, controlsOpen, inRoom, moveOpen])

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
  // Nothing is heard here but recorded lines, so a reply stays on the picture to be read, as in a tour.
  const unheard = voiceless !== undefined && agentConfig.tts.mode === 'browser'
  // A small world tells its story in the same place, so there a reply makes room for it once it can have been read,
  // which begins when the notice about it has gone.
  const [readReply, setReadReply] = useState<string>()
  const replyId = world && unheard && voiceless === 'known' && lastReply && !lastReply.isUser ? lastReply.id : undefined
  const replyLength = lastReply?.text.length ?? 0
  useEffect(() => {
    if (!replyId) return
    const timer = setTimeout(() => setReadReply(replyId), Math.max(6000, replyLength * 80))
    return () => clearTimeout(timer)
  }, [replyId, replyLength])
  // Its words go from the picture when another avatar takes over. The chat still has them.
  const standing = (tour || (unheard && !(world && lastReply?.id === readReply))) && lastReply && !lastReply.isUser && !lastReply.reported && lastReply.by === avatarName ? lastReply.text : ''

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
  useBack(micProblem !== null, () => setMicProblem(null))

  return (
    <div className={studio ? 'app-container studio-shell' : galleryOpen ? 'app-container with-gallery' : 'app-container'}>
      {/* From the top left to the bottom right, which is the way the Tab key goes. Where everything stands on each page is
          in the core's globals.css. */}
      <main className={controlsOpen ? 'viewport-container controls-open' : 'viewport-container'}>
        <h1 className="visually-hidden">{pageName}</h1>
        <ReplyAnnouncer characterName={avatarName} conversation={agent.services.conversation.state} />
        {!waitForJune && (
          <Viewport3D
            talk={talk}
            sceneConfig={activeSceneConfig}
            visemeService={agent.services.visemes}
            emoteService={agent.services.emotes}
            animationService={agent.services.animations}
            ttsService={agent.services.tts}
            setXRStore={setXRStore}
            onSceneActionsReady={setSceneActions}
          />
        )}
        {!studio && <>
        {scene?.locus && !inRoom && !galleryOpen && !immersive && !showOnboarding && <LocusStatus id={scene.locus} />}
        {scene && driving && <TouchControls key={touchKey} drive={driving} scene={outing ?? scene}
          name={avatarName || 'Companion'} cast={cast} company={company}
          duet={duet} setDuet={!world && !company && cast?.people[1].model ? setDuet : undefined}
          explore={world && !company && !story.exploring ? story.explore : undefined} />}
        {cast && !galleryOpen && !inRoom && !showOnboarding && !moveOpen && (!controlsOpen || (!tour && !world)) && (
          <CastPanel id={scene?.id} xr={xrStore} cast={cast} company={company} state={performance} room={!tour && !world}
            source={source(engine)} loading={!stage.ready || agent.state.llmLoading} start={startCast} leave={leaveCast} />
        )}
        {!company && (scene && tour ? !controlsOpen && <SceneConsole
          scene={scene}
          guide={guide}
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
          <DioramaControls id={world} story={story} showDialogue={!transcriptOpen && !voiceCaption && !standing}
            join={() => { agent.actions.stopSpeaking(); story.participate() }} />
        )}
        <div className="transcript">
          <ChatPanel
            characterName={avatarName}
            startCollapsed={tour || !!world || !!touch}
            roomGuide={scene && !scene.locus && !company && !inRoom && !immersive && !galleryOpen && !showOnboarding ? {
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
            activationState={guide?.session ? 'chat-only' : sessionState}
            onReport={handleReport}
          />
        </div>
        <div className="composer" data-voice-gesture>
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
          micError={micProblem && !appState.microphone ? 'Voice input is off' : null}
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
            AppConfigState.set((prev) => ({ ...prev, microphone: false }))
            stopAvatar()
            agent.actions.stopVADListening()
            agent.actions.toggleMicrophone(false)
          }}
        />
        <div className="captions" aria-hidden>
          <AvatarCaptionOverlay
            characterName={avatarName}
            // A phone has room for the chat or the caption, and both say the same. What the visitor is just saying is only here.
            visible={visitorSpeaks || (!company && !(isMobile && transcriptOpen && !galleryOpen))}
            text={voiceCaption || (controlsOpen ? '' : standing)}
            speaker={visitorSpeaks ? 'user' : 'avatar'}
            style={{
              bottom: 'max(var(--caption-bottom), var(--above-notice, 0rem))',
              width: 'var(--caption-width)',
              boxSizing: 'border-box',
              // A model's reply can be longer than a phone is high. It stays below the avatar's face and scrolls.
              ...(unheard && {
                maxHeight: 'clamp(9rem, 60% - max(var(--caption-bottom), var(--above-notice, 0rem)), 22rem)',
                overflowY: 'auto',
                pointerEvents: 'auto'
              })
            }}
          />
        </div>
        {!(isMobile && controlsOpen) && (
          <MovePanel
            name={avatarName}
            stage={inRoom ? room.stage : (outing ?? scene ?? sceneFor(undefined)).stage}
            open={moveOpen}
            onOpenChange={openMoves}
          />
        )}
        {!(isMobile && controlsOpen) && <GalleryButton />}
        </>}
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
        <VoiceNotice open={unheard && voiceless === 'told' && !micProblem} onDismiss={() => setVoiceless('known')} />
        <CrisisHelp onAllNumbers={openSafety} />
        <SafetySheet characterName={avatarName} scripted={!modelAnswers} />
        <ConsentSheet generatedNotice={modelAnswers} />
      </main>
      {studio ? <Suspense fallback={<p role="status">Opening Avatar Studio…</p>}>
        <Studio detail={studioDetail} setDetail={setStudioDetail} onPreview={setPreview} crop={crop} setCrop={setCrop} stop={stopAvatar}
          speaking={voiceStatus === 'speaking'} voiceMode={agentConfig.tts.mode}
          close={() => {
            setEditing(false)
            setPreview(undefined)
            setStudioDetail(false)
            const url = new URL(location.href)
            if (url.searchParams.has('studio')) {
              url.searchParams.delete('studio')
              if (url.searchParams.get('portrait') === '1') url.searchParams.delete('portrait')
              history.replaceState(history.state, '', url)
            }
          }} />
      </Suspense> : <Gallery
        openStudio={!inRoom && !immersive && !company && !showOnboarding ? () => {
          talk?.cancel()
          stopAvatar()
          if (appState.microphone) {
            AppConfigState.set(prev => ({ ...prev, microphone: false }))
            agent.actions.stopVADListening()
            agent.actions.toggleMicrophone(false)
          }
          closeGallery()
          setEditing(true)
        } : undefined}
        duet
        neural
        name={avatarName}
        scene={scene ?? sceneFor(undefined)}
        scripted={llmSettings.llm_provider === 'script'}
        voice={agentConfig.tts}
        agent={agent}
      />}
    </div>
  )
}
