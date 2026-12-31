import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPocketMicController, type PocketMic } from '../stt/pocketMic'
import { createAdaptiveEndpoint, handsFreeTiming } from './adaptiveEndpoint'
import { createMicVADController, type MicStreamHooks } from './micVadController'
import { vadAssetPaths } from './vadAssets'
import { defaultVadConfig, type VADConfig, type VADResult } from './vadConfig'

interface VADProbs {
  isSpeech: number
}

interface UseVADServiceProps {
  config?: Partial<VADConfig>
  nativeMic?: PocketMic
  onDeviceTranscript?: (text: string) => void
  offlineFrame?: (samples: Float32Array) => void
  onMisfire?: () => void
  onVADResult?: (result: VADResult) => void
  onSpeechStart?: () => void
  onConfirmedSpeech?: () => void
  onSpeechEnd?: (audio: ArrayBuffer) => void
  /** The mic was wanted and could not be opened. Nothing is listening, and nothing retries. */
  onUnavailable?: (error: unknown) => void
}

/** Loads the detector without opening the microphone; the controller starts it when it is wanted. */
const loadMicVAD = async (
  streams: MicStreamHooks,
  handlers: {
    threshold: number
    isWanted: () => boolean
    offlineFrame: (samples: Float32Array) => void
    offline: () => boolean
    onResult: (result: VADResult) => void
    onSpeechStart: () => void
    onConfirmedSpeech: () => void
    onSpeechEnd: (audio: ArrayBuffer) => void
    onMisfire: () => void
  }
) => {
  const { MicVAD } = await import('@ricky0123/vad-web')
  const { threshold, isWanted, onResult, onSpeechStart, onSpeechEnd, onMisfire } = handlers

  const originalWarn = console.warn
  console.warn = (...args) => {
    if (args[0]?.includes?.('onnxruntime') ||
        args[0]?.includes?.('Removing initializer')) {
      return // Suppress these warnings
    }
    originalWarn(...args)
  }

  try {
    const endpoint = createAdaptiveEndpoint(threshold, (timing) => vad.setOptions(timing), handlers.offline)
    const vad = await MicVAD.new({
      ...vadAssetPaths(),
      ...streams,
      startOnLoad: false,
      positiveSpeechThreshold: threshold,
      ...handsFreeTiming,
      pauseStream: (stream) => {
        endpoint.reset()
        return streams.pauseStream(stream)
      },
      onSpeechRealStart: () => {
        if (isWanted() && !endpoint.shortWord) handlers.onConfirmedSpeech()
      },
      model: 'v5',
      // A frame already being judged when the mic was turned off can still raise an event.
      onFrameProcessed: (probs: VADProbs, frame: Float32Array) => {
        if (!isWanted()) return
        handlers.offlineFrame(frame)
        endpoint.frame(probs.isSpeech, frame)
        if (probs.isSpeech > threshold) {
          onResult({
            isSpeech: true,
            confidence: probs.isSpeech
          })
        }
      },
      onSpeechStart: () => {
        if (!isWanted()) return
        onSpeechStart()
      },
      // Speech shorter than minSpeechMs, such as a cough: it comes in place of a speech end.
      onVADMisfire: () => {
        endpoint.reset()
        if (isWanted()) onMisfire()
      },
      onSpeechEnd: (audio: Float32Array) => {
        endpoint.reset()
        if (!isWanted()) return

        // Convert Float32Array to ArrayBuffer for compatibility
        const buffer = new ArrayBuffer(audio.length * 4)
        const view = new Float32Array(buffer)
        view.set(audio)

        onResult({
          isSpeech: false,
          confidence: 1.0,
          audio: buffer
        })

        onSpeechEnd(buffer)
      }
    })
    return vad
  } finally {
    console.warn = originalWarn
  }
}

export const useVADService = ({
  config: configPartial = {},
  offlineFrame,
  nativeMic,
  onDeviceTranscript,
  onMisfire,
  onVADResult,
  onSpeechStart,
  onConfirmedSpeech,
  onSpeechEnd,
  onUnavailable
}: UseVADServiceProps = {}) => {
  const config = useMemo(() => ({ ...defaultVadConfig, ...configPartial }), [configPartial])

  const [isListening, setIsListening] = useState(false)
  const [isDetecting, setIsDetecting] = useState(false)

  // The caller passes a new config object and new callbacks on every render, and MicVAD takes its
  // callbacks once, when it is made. Both are read through this ref, so an event runs the current
  // render's handlers, the actions below keep one identity, and a render never starts or loads
  // anything.
  const latestRef = useRef({ config, offlineFrame, onDeviceTranscript, onMisfire, onVADResult, onSpeechStart, onConfirmedSpeech, onSpeechEnd, onUnavailable })
  useLayoutEffect(() => {
    latestRef.current = { config, offlineFrame, onDeviceTranscript, onMisfire, onVADResult, onSpeechStart, onConfirmedSpeech, onSpeechEnd, onUnavailable }
  })

  const controller = useMemo(() => {
    const handleVADResult = (result: VADResult) => {
      // console.log('VAD Result:', result)
      setIsDetecting(result.isSpeech)

      // Call callback if provided
      latestRef.current.onVADResult?.(result)
    }

    if (nativeMic) return createPocketMicController(nativeMic, {
      listening: (on) => {
        setIsListening(on)
        if (!on) setIsDetecting(false)
      },
      start: () => {
        setIsDetecting(true)
        latestRef.current.onSpeechStart?.()
      },
      confirmed: () => latestRef.current.onConfirmedSpeech?.(),
      end: (text) => {
        setIsDetecting(false)
        latestRef.current.onDeviceTranscript?.(text)
      },
      misfire: () => {
        setIsDetecting(false)
        latestRef.current.onMisfire?.()
      },
      unavailable: (error) => latestRef.current.onUnavailable?.(error)
    })

    const created = createMicVADController({
      load: (streams) =>
        loadMicVAD(streams, {
          threshold: latestRef.current.config.vadThreshold,
          isWanted: () => created.isWanted(),
          offlineFrame: (frame) => latestRef.current.offlineFrame?.(frame),
          offline: () => !!latestRef.current.offlineFrame,
          onResult: handleVADResult,
          onSpeechStart: () => {
            setIsDetecting(true)
            latestRef.current.onSpeechStart?.()
          },
          onConfirmedSpeech: () => latestRef.current.onConfirmedSpeech?.(),
          onSpeechEnd: (audio) => {
            setIsDetecting(false)
            latestRef.current.onSpeechEnd?.(audio)
          },
          onMisfire: () => {
            setIsDetecting(false)
            latestRef.current.onMisfire?.()
          }
        }),
      onListeningChange: setIsListening,
      onUnavailable: (error) => latestRef.current.onUnavailable?.(error)
    })
    return created
  }, [nativeMic])

  /** Loads the detector ahead of use. It does not open the microphone. */
  const initializeVAD = useCallback(() => controller.load(), [controller])

  const startListening = useCallback(async () => {
    if (!latestRef.current.config.vadEnabled) return
    await controller.start()
  }, [controller])

  const stopListening = useCallback(async () => {
    setIsDetecting(false)
    await controller.stop()
  }, [controller])

  // Auto-start/stop based on microphone enabled setting
  useEffect(() => {
    if (config.microphoneEnabled && config.vadEnabled) {
      startListening()
    } else {
      stopListening()
    }
  }, [config.microphoneEnabled, config.vadEnabled, startListening, stopListening])

  // A hung model load or unanswered permission prompt must not leave the app armed indefinitely. stop() also
  // closes a stream granted after that. A page that is busy with a room has no time to start anything, so what
  // counts is twenty seconds in which it had, and a minute in any case.
  useEffect(() => {
    if (!config.microphoneEnabled || !config.vadEnabled || isListening) return
    const asked = Date.now()
    let seconds = 0
    const timer = setInterval(() => {
      seconds += 1
      if (seconds < 20 && Date.now() - asked < 60_000) return
      clearInterval(timer)
      if (!controller.isWanted()) return
      void stopListening()
      latestRef.current.onUnavailable?.(new Error('Microphone startup timed out'))
    }, 1000)
    return () => clearInterval(timer)
  }, [config.microphoneEnabled, config.vadEnabled, controller, isListening, stopListening])

  // Retire the previous owner before the next input path can receive events.
  useLayoutEffect(() => {
    return () => {
      void controller.release()
    }
  }, [controller])

  const actions = useMemo(
    () => ({
      startListening,
      stopListening,
      initializeVAD
    }),
    [startListening, stopListening, initializeVAD]
  )

  const state = useMemo(() => ({
    isListening,
    isDetecting
  }), [isListening, isDetecting])

  return useMemo(
    () => ({
      state,
      actions
    }),
    [state, actions]
  )
}
