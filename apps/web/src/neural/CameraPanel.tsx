import { Dictate } from './Dictate'
import { Camera, RefreshCw, ScanFace, ScanEye, SwitchCamera } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { capture, preview } from './camera'

export function CameraPanel({
  finish,
  canChat
}: {
  finish: (mode: 'vision' | 'portrait', photo: HTMLCanvasElement, question: string) => void
  canChat: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [lens, setLens] = useState<'user' | 'environment'>('user')
  const [shot, setShot] = useState(false)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  const [question, setQuestion] = useState('')
  const [own, setOwn] = useState(false)
  useEffect(() => {
    if (shot || !video.current || problem) return
    return preview(video.current, lens, setProblem)
  }, [lens, shot, problem])
  function snap() {
    if (!capture(video.current!, canvas.current!)) {
      setProblem('No picture yet. Retry once you can see the preview.')
      return
    }
    setReady(false)
    setShot(true)
  }
  return (
    <>
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        !shot && <p>Preview only. Take one photo to review it here. No audio.</p>
      )}
      <video
        ref={video}
        muted
        playsInline
        hidden={shot || !!problem}
        data-lens={lens}
        onPlaying={() => setReady(true)}
      />
      <canvas ref={canvas} hidden={!shot} aria-label="Snapshot for review" />
      {problem ? (
        <button
          onClick={() => {
            setReady(false)
            setProblem('')
          }}
        >
          Retry camera
        </button>
      ) : shot ? (
        <>
          <div className="nw-row">
            <button
              onClick={() => {
                canvas.current!.width = 0
                setShot(false)
                setOwn(false)
              }}
            >
              <RefreshCw />
              Retake
            </button>
            <span>Camera off</span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              finish('vision', canvas.current!, question.trim() || 'What do you see?')
            }}
          >
            <div className="nw-question">
              <input
                maxLength={220}
                value={question}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="What do you see?"
                aria-label="Ask about this photo"
              />
              <Dictate
                label="Dictate a photo question"
                write={(words) => setQuestion((before) => (before + ' ' + words).trim().slice(0, 220))}
              />
            </div>
            <button className="nw-primary">
              <ScanEye />
              Ask about photo
            </button>
          </form>
          <p>{canChat ? 'Uses this frame once.' : 'Loads a 320 MB local AI model.'} The photo stays on this device.</p>
          <hr />
          <label>
            <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />
            This is my face or I have permission to animate it.
          </label>
          <button disabled={!own} onClick={() => finish('portrait', canvas.current!, '')}>
            <ScanFace />
            Use as portrait
          </button>
          <p>Pocket Avatar · Up to 270 MB for face and voice. Use one face in good light.</p>
        </>
      ) : (
        <div className="nw-row">
          <button className="nw-primary" disabled={!ready} onClick={snap}>
            <Camera />
            Take photo
          </button>
          <button
            onClick={() => {
              setReady(false)
              setLens(lens === 'user' ? 'environment' : 'user')
            }}
          >
            <SwitchCamera />
            Flip
          </button>
        </div>
      )}
    </>
  )
}
