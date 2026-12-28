import {
  DataTexture,
  FloatType,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Color,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
  Vector4,
  type Camera,
  type Object3D
} from 'three'
import { decodeSplat } from './scanSplat'

// Covariance = uuᵀ + vvᵀ + nnᵀ. Project through the perspective
// derivative, then factor the 2D covariance to obtain the ellipse axes.
const vertexShader = `
uniform sampler2D field;
uniform vec2 viewport;
uniform float verticalScale;
varying vec2 sigma;
varying vec4 tint;
void main(){
 int start=gl_InstanceID*4;
 ivec2 texel=ivec2(start%1024,start/1024);
 vec4 samplePoint=texelFetch(field,texel,0);
 vec3 p=samplePoint.xyz;
 vec3 u=texelFetch(field,texel+ivec2(1,0),0).xyz;
 vec3 v=texelFetch(field,texel+ivec2(2,0),0).xyz;
 vec3 n=normalize(cross(u,v))*min(length(u),length(v))*.14;
 tint=vec4(texelFetch(field,texel+ivec2(3,0),0).rgb,samplePoint.w);
 vec4 clip=projectionMatrix*vec4(p,1.);
 vec2 f=vec2(projectionMatrix[0].x,projectionMatrix[1].y)*.5*viewport/clip.w;
 vec3 du=vec3(u.x,v.x,n.x),dv=vec3(u.y,v.y,n.y),dz=vec3(u.z,v.z,n.z);
 vec3 dx=f.x*(du+p.x*dz/clip.w);
 vec3 dy=f.y*(dv+p.y*dz/clip.w);
 if(verticalScale>0.){
   clip.y=(verticalScale*max(-.45,p.y)-projectionMatrix[2].y)*clip.w+min(0.,p.y+.45)*projectionMatrix[1].y;
   if(p.y>-.45)dy=.5*viewport.y*verticalScale*dv;
 }
 float a=sqrt(dot(dx,dx)+.22);
 float b=dot(dx,dy)/a;
 float c=sqrt(max(.22,dot(dy,dy)+.22-b*b));
 sigma=position.xy*2.8;
 vec2 delta=mat2(a,b,0.,c)*sigma;
 clip.xy+=2.*delta*clip.w/viewport;
 // Keep the cloud on the visible side of its own depth-writing mesh.
 float lift=min(.004,.55*(length(u)+length(v)));
 clip.z=clip.w*(projectionMatrix*vec4(p+vec3(0.,0.,lift),1.)).z/max(.001,clip.w-lift);
 gl_Position=clip;
}`
const fragmentShader = `
varying vec2 sigma;
varying vec4 tint;
uniform float strength;
void main(){
 float d=dot(sigma,sigma);
 if(d>7.84)discard;
 gl_FragColor=vec4(sRGBTransferEOTF(tint).rgb,strength*tint.a*exp(-.5*d));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`

// The GLB holds the local fit at each corner. A Gaussian lives at the
// barycentre. Store the resting azimuth axis in the triangle's own frame
// so a head turn changes shading even if the camera stays put.
function binding(mesh: Mesh, limit: number) {
  const g = mesh.geometry,
    index = g.index,
    attr = g.attributes._splat,
    p = g.attributes.position
  if (
    !index ||
    !p ||
    !attr ||
    attr.itemSize !== 4 ||
    attr.count !== p.count ||
    !p.count ||
    p.count > 250000 ||
    index.count > 1500000 ||
    index.count % 3 !== 0
  )
    return
  const ids: number[] = [],
    fields: number[] = []
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    n = new Vector3(),
    side = new Vector3(),
    up = new Vector3()
  const step = Math.max(1, Math.ceil(index.count / (3 * limit)))
  const color = new Float32Array(6)
  for (let k = 0; k < index.count; k += 3 * step) {
    const i = index.getX(k),
      j = index.getX(k + 1),
      h = index.getX(k + 2)
    if (i >= p.count || j >= p.count || h >= p.count) continue
    color.fill(0)
    let sum = 0
    for (const id of [i, j, h]) {
      const w = attr.getW(id)
      if (!(w >= 0 && w <= 1)) return
      sum += w
      for (let d = 0; d < 3; d++) {
        const packed = attr.getComponent(id, d)
        if (!Number.isInteger(packed) || packed < 0 || packed > (d === 2 ? 16777215 : 65535)) return
        const [base, gain] = decodeSplat(packed)
        color[d] += w * base
        color[d + 3] += w * gain
      }
    }
    if (sum < 0.18) continue
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, j).sub(a).normalize()
    c.fromBufferAttribute(p, h).sub(a)
    n.crossVectors(b, c).normalize()
    side.set(n.z, 0, -n.x).normalize()
    if (side.lengthSq() < 0.5) continue
    up.crossVectors(n, b)
    ids.push(i, j, h)
    fields.push(...color.map((x) => x / (sum * 255)), side.dot(b), side.dot(up), sum / 3)
  }
  if (!ids.length) return
  const vertices = Uint32Array.from(ids),
    coefficients = Float32Array.from(fields)
  const points = new Float32Array(3 * p.count)
  const unique = Uint32Array.from(new Set(ids))
  const modelView = new Matrix4(),
    point = new Vector3(),
    v = new Vector3(),
    t = new Vector3()
  const center = new Vector3(),
    eye = new Vector3()
  function project(camera: Camera, out: Float32Array, offset: number) {
    if (!mesh.visible) return offset
    modelView.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
    for (const i of unique)
      mesh
        .getVertexPosition(i, point)
        .applyMatrix4(modelView)
        .toArray(points, i * 3)
    for (let k = 0; k < vertices.length; k += 3) {
      a.fromArray(points, 3 * vertices[k])
      b.fromArray(points, 3 * vertices[k + 1])
      c.fromArray(points, 3 * vertices[k + 2])
      center
        .copy(a)
        .add(b)
        .add(c)
        .multiplyScalar(1 / 3)
      if (center.z >= -0.02) continue
      eye.copy(center).normalize().negate()
      v.copy(c).addScaledVector(a, -0.5).addScaledVector(b, -0.5)
      b.sub(a)
      n.crossVectors(b, v)
      if (!(n.lengthSq() > 1e-18)) continue
      n.normalize()
      const facing = n.dot(eye)
      if (!(facing > 0.08)) continue
      const q = k * 3
      t.copy(b).normalize()
      up.crossVectors(n, t)
      const direction = t.dot(eye) * coefficients[q + 6] + up.dot(eye) * coefficients[q + 7]
      center.toArray(out, offset)
      out[offset + 3] = coefficients[q + 8] * Math.min(1, facing * 3)
      b.multiplyScalar(0.38).toArray(out, offset + 4)
      v.multiplyScalar(0.44).toArray(out, offset + 8)
      for (let d = 0; d < 3; d++)
        out[offset + 12 + d] = Math.max(0, Math.min(1, coefficients[q + d] + direction * coefficients[q + 3 + d]))
      offset += 16
    }
    return offset
  }
  return { count: ids.length / 3, project }
}

export function bindSplats(root: Object3D) {
  if (root.userData.companionSplats?.version !== 1) return
  const meshes: Mesh[] = []
  root.traverse((o) => {
    if (o instanceof Mesh && o.geometry.attributes._splat) meshes.push(o)
  })
  if (!meshes.length || meshes.length > 12) return
  const total = meshes.reduce((n, m) => n + (m.geometry.index?.count ?? 0), 0)
  if (!total || total > 2400000) return
  const parts = meshes.flatMap((mesh) => {
    const part = binding(mesh, Math.max(512, Math.floor((125000 * (mesh.geometry.index?.count ?? 0)) / total)))
    return part ? [part] : []
  })
  const count = parts.reduce((n, p) => n + p.count, 0)
  if (!count) return
  const height = Math.ceil(count / 256)
  const data = new Float32Array(1024 * height * 4),
    unsorted = new Float32Array(count * 16)
  const bins = new Uint32Array(4096)
  const field = new DataTexture(data, 1024, height, RGBAFormat, FloatType)
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.instanceCount = count
  const material = new ShaderMaterial({
    uniforms: {
      field: { value: field },
      viewport: { value: [1, 1] },
      strength: { value: 0.32 },
      verticalScale: { value: 0 }
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false
  })
  const drawable = new Mesh(geometry, material)
  drawable.name = 'Studio_BoundSplats'
  drawable.frustumCulled = false
  drawable.raycast = () => {}
  const viewport = new Vector4()
  function project(camera: Camera) {
    let length = 0
    for (const part of parts) length = part.project(camera, unsorted, length)
    let near = -Infinity,
      far = Infinity
    for (let i = 2; i < length; i += 16) {
      near = Math.max(near, unsorted[i])
      far = Math.min(far, unsorted[i])
    }
    const scale = (bins.length - 1) / (near - far || 1)
    bins.fill(0)
    for (let i = 2; i < length; i += 16) bins[Math.floor((unsorted[i] - far) * scale)]++
    let next = 0
    for (let k = 0; k < bins.length; k++) {
      const n = bins[k]
      bins[k] = next
      next += n
    }
    for (let i = 0; i < length; i += 16) {
      const dst = 16 * bins[Math.floor((unsorted[i + 2] - far) * scale)]++
      for (let j = 0; j < 16; j++) data[dst + j] = unsorted[i + j]
    }
    geometry.instanceCount = length / 16
    field.needsUpdate = true
    return data
  }
  drawable.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getCurrentViewport(viewport)
    material.uniforms.viewport.value[0] = viewport.z
    material.uniforms.viewport.value[1] = viewport.w
    project(camera)
  }
  // Use disposable, unlit vertex colours only in the inspection view.
  // Keep the original materials and geometry for playback and export.
  const coverage = new MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  const layers = new Map<Mesh, Mesh['material']>()
  function showCoverage(active: boolean) {
    if (active === layers.size > 0) return
    if (!active) {
      for (const [mesh, original] of layers) mesh.material = original
      layers.clear()
      return
    }
    const color = new Color()
    for (const mesh of meshes) {
      const g = mesh.geometry,
        fit = g.attributes._splat
      if (fit.itemSize !== 4 || fit.count !== g.attributes.position?.count || fit.count > 250000) continue
      if (!g.attributes.color) {
        const rgb = new Float32Array(3 * fit.count)
        for (let i = 0; i < fit.count; i++) {
          const views = fit.getZ(i) >>> 16
          color.setHex(!views ? 0xc73867 : views < 3 ? 0xffbd47 : 0x15777c).toArray(rgb, 3 * i)
        }
        g.setAttribute('color', new Float32BufferAttribute(rgb, 3))
      }
      layers.set(mesh, mesh.material)
      mesh.material = coverage
    }
  }
  root.add(drawable)
  return {
    drawable,
    count,
    showCoverage,
    project,
    dispose() {
      showCoverage(false)
      coverage.dispose()
      drawable.removeFromParent()
      geometry.dispose()
      material.dispose()
      field.dispose()
    }
  }
}
