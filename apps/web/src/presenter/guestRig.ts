import { guestDetector } from '@ci-avatar/core/components/guestFace'
import { guestMesh } from './guestMesh'

type Shape = { speaking?: boolean; open: number; wide: number; round: number }
const width = 384
function surface() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = width
  return canvas
}

// The face is a projected 3D landmark surface, with its original neutral
// positions as texture coordinates. Its moving inner lip is a stencil over
// a shaded oral cavity aligned to the corners of this particular mouth.
function mouth(ctx: CanvasRenderingContext2D, pose: Float32Array, open: number) {
  if (open < 0.035) return
  const x = (i: number) => pose[i * 2] * width,
    y = (i: number) => pose[i * 2 + 1] * width
  const w = Math.hypot(x(78) - x(308), y(78) - y(308))
  const gap = Math.hypot(x(14) - x(13), y(14) - y(13))
  if (gap < 0.5 || w < 2) return
  ctx.save()
  ctx.translate((x(78) + x(308)) * 0.5, (y(14) + y(13)) * 0.5)
  ctx.rotate(Math.atan2(y(308) - y(78), x(308) - x(78)))
  ctx.scale(w, gap)
  const shade = ctx.createLinearGradient(0, -0.6, 0, 0.6)
  shade.addColorStop(0, '#48181c')
  shade.addColorStop(0.52, '#240f13')
  shade.addColorStop(1, '#833e46')
  ctx.fillStyle = shade
  ctx.fillRect(-0.62, -0.95, 1.24, 1.9)
  if (gap > 2) {
    const teeth = ctx.createLinearGradient(0, -0.5, 0, -0.1)
    teeth.addColorStop(0, '#725554')
    teeth.addColorStop(1, '#d7c4ae')
    ctx.fillStyle = teeth
    ctx.beginPath()
    ctx.moveTo(-0.36, -0.72)
    ctx.quadraticCurveTo(-0.35, -0.05, 0, -0.12)
    ctx.quadraticCurveTo(0.35, -0.05, 0.36, -0.72)
    ctx.fill()
    ctx.clip()
    // The fronts reflect more light than the edges between teeth.
    const enamel = ctx.createLinearGradient(-0.36, 0, 0.36, 0)
    for (const seam of [0, 0.13, 0.29, 0.5, 0.71, 0.87, 1]) {
      if (seam > 0) enamel.addColorStop(seam - 0.035, 'rgba(84,41,34,0)')
      enamel.addColorStop(seam, 'rgba(84,41,34,.36)')
      if (seam < 1) enamel.addColorStop(seam + 0.035, 'rgba(84,41,34,0)')
    }
    ctx.fillStyle = enamel
    ctx.fillRect(-0.5, -0.8, 1, 0.8)
  }
  ctx.restore()
}

function project() {
  const canvas = surface()
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true })
  if (!gl) throw Error('No guest graphics context')
  const program = gl.createProgram()!
  const shader = (kind: number, code: string) => {
    const part = gl.createShader(kind)!
    gl.shaderSource(part, '#version 300 es\n' + code)
    gl.compileShader(part)
    if (!gl.getShaderParameter(part, gl.COMPILE_STATUS)) throw Error('Guest shader failed')
    gl.attachShader(program, part)
  }
  shader(
    gl.VERTEX_SHADER,
    `layout(location=0) in vec2 uv;
    layout(location=1) in vec2 pos;
    out vec2 photo;
    void main(){photo=uv;gl_Position=vec4(pos*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}`
  )
  shader(
    gl.FRAGMENT_SHADER,
    `precision highp float;
    in vec2 photo;
    uniform sampler2D tex;
    out vec4 pixel;
    void main(){pixel=texture(tex,photo);}`
  )
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Guest shader link failed')
  gl.useProgram(program)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  const coordinates = [gl.createBuffer(), gl.createBuffer()]
  for (const index of [0, 1]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, coordinates[index])
    gl.vertexAttribPointer(index, 2, gl.FLOAT, false, 0, 0)
    gl.enableVertexAttribArray(index)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 1, 1]), gl.STATIC_DRAW)
  }
  // Exercise the shader before any visitor supplies an image.
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  return (photo: ImageBitmap, mesh: ReturnType<typeof guestMesh>, reduced: boolean) => {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.triangles, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, coordinates[0])
    gl.bufferData(gl.ARRAY_BUFFER, mesh.uv, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, coordinates[1])
    const output = surface()
    const ctx = output.getContext('2d', { alpha: false })!
    const start = performance.now()
    return (shape: Shape) => {
      const pose = mesh.pose(performance.now() - start, shape, reduced)
      gl.bufferData(gl.ARRAY_BUFFER, pose, gl.STREAM_DRAW)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawElements(gl.TRIANGLES, mesh.triangles.length, gl.UNSIGNED_SHORT, 0)
      if (gl.isContextLost()) return undefined
      ctx.drawImage(photo, 0, 0, width, width)
      mouth(ctx, pose, shape.open)
      ctx.drawImage(canvas, 0, 0)
      return output.toDataURL('image/jpeg', 0.86).split(',')[1]
    }
  }
}

export async function openGuest() {
  const create = project()
  const detect = await guestDetector()
  let draw: ((value: Shape) => string) | undefined
  return {
    async fit(jpeg: string, reduced: boolean) {
      if (draw) throw Error('Single-use rig')
      const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
      const { points, edges } = detect(image)
      const mesh = guestMesh(points, edges)
      let render = create(image, mesh, reduced)
      draw = (shape) => {
        const frame = render(shape)
        if (frame) return frame
        // A driver reset during detector teardown can invalidate the
        // primed graphics context. The fitted landmarks remain available.
        render = project()(image, mesh, reduced)
        const retry = render(shape)
        if (!retry) throw Error('Lost guest renderer')
        return retry
      }
    },
    draw(value: Shape) {
      if (!draw) throw Error('No portrait')
      return draw(value)
    },
  }
}
