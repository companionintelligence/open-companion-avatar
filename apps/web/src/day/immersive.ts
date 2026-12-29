import * as T from 'three'

// A world-space interface for opaque headsets. Only write the canvas when
// captions change. The room stays still instead of following the viewer.
export function immersiveCard() {
  const sheet = document.createElement('canvas')
  sheet.width = 900
  sheet.height = 498
  const g = sheet.getContext('2d')!
  const texture = new T.CanvasTexture(sheet)
  texture.colorSpace = T.SRGBColorSpace
  const panel = new T.Mesh(
    new T.PlaneGeometry(1.18, 0.653),
    new T.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true })
  )
  panel.visible = false
  let last = ''
  function repaint(chapter: number, title: string, words: string, phase: string) {
    const key = JSON.stringify([chapter, title, words, phase])
    if (key === last) return
    last = key
    g.clearRect(0, 0, 900, 498)
    g.beginPath()
    g.roundRect(4, 4, 892, 490, 38)
    g.fillStyle = '#0c2022'
    g.fill()
    g.strokeStyle = '#7da69a'
    g.lineWidth = 3
    g.stroke()
    g.fillStyle = '#bff4d9'
    g.font = 'bold 27px sans-serif'
    g.fillText('JUNE COMES HOME   /   ' + phase.toUpperCase(), 48, 66)
    g.fillStyle = '#ffdda4'
    g.font = '66px Georgia'
    g.fillText(title, 46, 150, 812)
    g.fillStyle = '#fff9eb'
    g.font = '36px sans-serif'
    let line = '',
      y = 222
    for (const word of words.split(' ')) {
      if (line && g.measureText(line + ' ' + word).width > 805) {
        g.fillText(line, 48, y, 805)
        line = ''
        y += 45
      }
      line += (line ? ' ' : '') + word
    }
    if (y <= 386) g.fillText(line, 48, y, 805)
    g.fillStyle = '#bff4d9'
    g.font = 'bold 26px sans-serif'
    const action =
      phase === 'Ready'
        ? 'Select to ask   /   Voice via private Hub'
        : phase === 'Listening'
          ? 'Select to send   /   Squeeze to discard'
          : phase === 'Speaking' || phase === 'Paused'
            ? 'Select to interrupt   /   Squeeze to ' + (phase === 'Speaking' ? 'pause' : 'resume')
            : phase === 'Thinking'
              ? 'Select to interrupt'
              : phase
    g.fillText(action, 48, 449, 804)
    texture.needsUpdate = true
  }
  return { panel, repaint }
}
