/**
 * Optional, causal 448 -> 896 presentation for the John portrait.
 * Processing follows decode. No extra network requests, readbacks or audio waits.
 * Only the last source frame is retained, never another turn or speaker.
 */
type Enhancer = {
  render(frame: ImageBitmap, index: number): HTMLCanvasElement | undefined
  reset(): void
  dispose(): void
}

const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  uv=vec2(p.x,1.-p.y);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`

const fragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 result;
uniform sampler2D current;
uniform sampler2D prior;
uniform bool useHistory;
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
  // Bounded spatial recovery. Keep the original chroma and local extrema.
  const vec2 dx=vec2(1./448.,0.);
  const vec2 dy=dx.yx;
  vec3 c=texture(current,uv).rgb;
  vec3 l=texture(current,uv-dx).rgb,r=texture(current,uv+dx).rgb;
  vec3 u=texture(current,uv-dy).rgb,d=texture(current,uv+dy).rgb;
  vec3 low=min(c,min(min(l,r),min(u,d)));
  vec3 high=max(c,max(max(l,r),max(u,d)));
  float detail=luma(c-(l+r+u+d)*.25);
  float local=luma(high-low);
  // Limit the effect to the portrait. No history on the mouth, jaw or room.
  float face=1.-smoothstep(.70,1.,length((uv-vec2(.5,.48))/vec2(.255,.345)));
  float valid=face*(1.-smoothstep(.55,.62,uv.y));
  float temporal=0.;
  if(useHistory && valid>0.){
    vec3 old=texture(prior,uv).rgb;
    vec3 diff=old-c;
    float change=max(max(abs(diff.x),abs(diff.y)),abs(diff.z));
    float confidence=1.-smoothstep(.009,.050,change);
    // Reject moving contours even where the central colors happen to match.
    vec3 grad=texture(prior,uv-dx).rgb-texture(prior,uv+dx).rgb-(l-r);
    grad=abs(grad)+abs(texture(prior,uv-dy).rgb-texture(prior,uv+dy).rgb-(u-d));
    confidence*=1.-smoothstep(.025,.115,luma(grad));
    temporal=valid*confidence*luma(clamp(old,low,high)-c)*.46;
  }
  float gain=face*mix(.86,.38,smoothstep(.10,.34,local))*smoothstep(.012,.065,local);
  float lift=clamp(detail*gain,-.042,.042)+temporal;
  result=vec4(clamp(c+vec3(lift),low,high),1.);
}`

export function createJohnEnhancer(actor: string): Enhancer | undefined {
  if (
    actor !== 'john' ||
    typeof window === 'undefined' ||
    new URLSearchParams(window.location.search).get('enhance') !== '1'
  )
    return
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 896
  let gl: WebGL2RenderingContext | null
  try {
    gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      failIfMajorPerformanceCaveat: true,
    })
  } catch {
    return
  }
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  const textures: WebGLTexture[] = []
  let last = -1
  let closed = false
  const reset = () => {
    last = -1
  }
  const dispose = () => {
    if (closed) return
    closed = true
    reset()
    for (const tex of textures) gl.deleteTexture(tex)
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  try {
    for (const [kind, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind)
      if (!shader) throw Error()
      gl.shaderSource(shader, src)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error()
    gl.useProgram(program)
    gl.viewport(0, 0, 896, 896)
    for (const unit of [gl.TEXTURE0, gl.TEXTURE1]) {
      const tex = gl.createTexture()
      if (!tex) throw Error()
      textures.push(tex)
      gl.activeTexture(unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 448, 448)
      for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR)
      for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE)
    }
    gl.uniform1i(gl.getUniformLocation(program, 'current'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'prior'), 1)
    const history = gl.getUniformLocation(program, 'useHistory')
    canvas.addEventListener('webglcontextlost', dispose, { once: true })
    return {
      render(frame, index) {
        if (closed || gl.isContextLost() || frame.width !== 448 || frame.height !== 448) {
          reset()
          return
        }
        try {
          const now = index & 1
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, textures[1 - now])
          gl.activeTexture(gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, textures[now])
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame)
          gl.uniform1i(history, last >= 0 && last + 1 === index ? 1 : 0)
          gl.drawArrays(gl.TRIANGLES, 0, 3)
          if (gl.isContextLost()) return
          last = index
          return canvas
        } catch {
          dispose()
          return
        }
      },
      reset,
      dispose,
    }
  } catch {
    dispose()
    return
  }
}
