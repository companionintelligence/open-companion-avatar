/* global Blob, createImageBitmap */
// A small WebGL 2 renderer for Studio's textured, skinned triangle meshes.
// The solver and animation sampler are independent of this renderer.
import { skinMatrices } from '../../packages/core/studio-assets/CompanionClothPortable.mjs'

const vertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 joints;
layout(location=4) in vec4 weights;
layout(location=5) in vec4 vertexColor;
uniform highp sampler2D bones;
uniform mat3 camera;
uniform vec3 eye;
uniform vec2 focus;
uniform vec2 center;
uniform bool floorPass;
out vec3 vNormal;
out vec3 vWorld;
out vec2 vUv;
out vec4 vColor;

mat4 bone(float index) {
  int i = int(index);
  return mat4(texelFetch(bones, ivec2(0,i), 0), texelFetch(bones, ivec2(1,i), 0),
              texelFetch(bones, ivec2(2,i), 0), texelFetch(bones, ivec2(3,i), 0));
}

void main() {
  if (floorPass) {
    vUv = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
    vWorld = vec3(center.x + vUv.x * 0.88, 0.001, center.y + vUv.y * 0.69);
    vNormal = vec3(0.0, 1.0, 0.0);
  } else {
    mat4 skin = weights.x * bone(joints.x) + weights.y * bone(joints.y)
              + weights.z * bone(joints.z) + weights.w * bone(joints.w);
    vWorld = (skin * vec4(position, 1.0)).xyz;
    vNormal = mat3(skin) * normal;
    vUv = uv;
    vColor = vertexColor;
  }
  vec3 p = camera * (vWorld - eye);
  gl_Position = vec4(p.xy * focus, 1.001 * p.z - 0.050025, p.z);
}`

const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D colorMap;
uniform sampler2D normalMap;
uniform sampler2D materialMap;
uniform mat3 colorUV;
uniform mat3 normalUV;
uniform mat3 materialUV;
uniform vec3 eye;
uniform vec4 tint;
uniform float cutoff;
uniform float roughness;
uniform float metallic;
uniform float normalScale;
uniform bool floorPass;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;
out vec4 pixel;

// Recover the tangent frame after both deformation passes. This also
// handles garment meshes whose original glTF has no tangent attribute.
vec3 detailNormal(vec3 n, vec2 uv) {
  vec3 tx = dFdx(vWorld), ty = dFdy(vWorld);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  float determinant = ux.x * uy.y - ux.y * uy.x;
  if (normalScale == 0.0 || abs(determinant) < 1e-12) return n;
  vec3 tangent = (tx * uy.y - ty * ux.y) / determinant;
  vec3 bitangent = (ty * ux.x - tx * uy.x) / determinant;
  tangent -= n * dot(n, tangent);
  if (dot(tangent, tangent) < 1e-12) return n;
  tangent = normalize(tangent);
  vec3 b = cross(n, tangent);
  b *= dot(b, bitangent) < 0.0 ? -1.0 : 1.0;
  vec3 detail = texture(normalMap, uv).xyz * 2.0 - 1.0;
  return normalize(mat3(tangent, b, n) * vec3(normalScale * detail.xy, detail.z));
}

void main() {
  if (floorPass) {
    pixel = vec4(0.015,0.02,0.04,0.66*(1.0-smoothstep(0.02,1.0,length(vUv))));
    return;
  }
  vec4 texel = texture(colorMap, (colorUV * vec3(vUv,1.0)).xy) * tint * vColor;
  vec2 material = texture(materialMap, (materialUV * vec3(vUv,1.0)).xy).gb;
  float r = clamp(roughness * material.x, 0.08, 1.0);
  float m = metallic * material.y;
  if (texel.a < cutoff) discard;
  vec3 n = detailNormal(normalize(vNormal), (normalUV * vec3(vUv,1.0)).xy);
  if (!gl_FrontFacing) n = -n;
  vec3 view = normalize(eye - vWorld);
  vec3 key = normalize(vec3(0.64,1.0,0.95));
  vec3 rim = normalize(vec3(-0.85,0.65,-1.0));
  vec3 light = vec3(0.61,0.66,0.72)*(0.96+0.23*n.y)
             + vec3(0.86,0.79,0.7)*max(dot(key,n),0.0)
             + vec3(0.56,0.68,0.8)*max(dot(rim,n),0.0);
  float sheen = pow(max(0.0, dot(n, normalize(key + view))), mix(170.0, 6.0, r*r)) * (1.0-0.92*r);
  vec3 specular = mix(vec3(0.055),texel.rgb,m) * (sheen + 0.2 * m);
  float edge = pow(max(0.0, 1.0 - abs(dot(view,n))),3.0);
  vec3 rgb = texel.rgb * light * (1.0-0.45*m) + specular + vec3(0.021,0.031,0.052)*edge;
  pixel = vec4(pow(max(vec3(0.0),rgb), vec3(1.0/2.2)),cutoff < 0.0 ? texel.a : 1.0);
}`

function program(gl) {
  if (!gl || gl.isContextLost())
    throw new Error('WebGL 2 is not available. Reopen the example after graphics access recovers.')
  const result = gl.createProgram()
  try {
    for (const [stage, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource]
    ]) {
      const shader = gl.createShader(stage)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(result, shader)
      gl.deleteShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) || 'WebGL shader compilation failed.')
    }
    gl.linkProgram(result)
    if (!gl.getProgramParameter(result, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(result) || 'WebGL shader linking failed.')
    return result
  } catch (error) {
    gl.deleteProgram(result)
    throw error
  }
}

function textureTransform(info) {
  const transform = info?.extensions?.KHR_texture_transform ?? {}
  const [x, y] = transform.scale ?? [1, 1]
  const [u, v] = transform.offset ?? [0, 0]
  const c = Math.cos(transform.rotation ?? 0),
    s = Math.sin(transform.rotation ?? 0)
  return [x * c, x * s, 0, -y * s, y * c, 0, u, v, 1]
}

export async function createRenderer(gl, model, cloth) {
  const shader = program(gl)
  const uniforms = {}
  for (const name of [
    'camera',
    'eye',
    'focus',
    'center',
    'floorPass',
    'tint',
    'cutoff',
    'roughness',
    'metallic',
    'bones',
    'colorMap',
    'colorUV',
    'normalUV',
    'materialUV',
    'normalMap',
    'normalScale',
    'materialMap'
  ])
    uniforms[name] = gl.getUniformLocation(shader, name)
  const releases = [() => gl.deleteProgram(shader)]
  const surfaces = []
  const images = new Map()
  const panels = new Map(cloth.panels.map((panel) => [panel.node, panel]))
  const hip = model.nodeIndex.get('Hips') * 16
  function dispose() {
    while (releases.length) releases.pop()()
  }
  function texture() {
    const handle = gl.createTexture()
    releases.push(() => gl.deleteTexture(handle))
    gl.bindTexture(gl.TEXTURE_2D, handle)
    return handle
  }
  function buffer(target, data, dynamic = false) {
    const handle = gl.createBuffer()
    releases.push(() => gl.deleteBuffer(handle))
    gl.bindBuffer(target, handle)
    gl.bufferData(target, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW)
    return handle
  }
  function attribute(slot, width, data, dynamic = false) {
    const handle = buffer(gl.ARRAY_BUFFER, data, dynamic)
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot, width, gl.FLOAT, false, 0, 0)
    return handle
  }
  async function materialTexture(info, srgb = false) {
    const source = info === undefined ? -1 : model.document.textures[info.index].source
    const key = source + (srgb ? '-color' : '-data')
    if (images.has(key)) return images.get(key)
    const handle = texture()
    if (source === -1) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]))
    } else {
      const { bytes, mimeType, width, height } = model.image(source)
      let bitmap
      try {
        bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }), {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none'
        })
      } catch {
        throw new Error('Could not decode an embedded texture. Choose a complete Studio GLB.')
      }
      try {
        const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE)
        if (bitmap.width !== width || bitmap.height !== height || bitmap.width > limit || bitmap.height > limit)
          throw new Error('The embedded texture dimensions are invalid or exceed the WebGL device limit.')
        gl.bindTexture(gl.TEXTURE_2D, handle)
        gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
      } finally {
        bitmap.close()
      }
    }
    gl.generateMipmap(gl.TEXTURE_2D)
    images.set(key, handle)
    return handle
  }
  try {
    for (const mesh of model.meshes) {
      const material = model.document.materials?.[mesh.material] ?? {}
      const pbr = material.pbrMetallicRoughness ?? {}
      const color = await materialTexture(pbr.baseColorTexture, true)
      const normalMap = await materialTexture(material.normalTexture)
      const materialMap = await materialTexture(pbr.metallicRoughnessTexture)
      const panel = panels.get(mesh.node)
      const strand = cloth.strands.get(mesh.node)
      const skin = model.skins[mesh.skin]
      const palette = new Float32Array(skin.inverse.length)
      const bones = texture()
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 4, skin.joints.length)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      const vao = gl.createVertexArray()
      releases.push(() => gl.deleteVertexArray(vao))
      gl.bindVertexArray(vao)
      const position = attribute(0, 3, mesh.positions, Boolean(panel || strand || model.shapes?.has(mesh.node)))
      const normal = attribute(1, 3, mesh.normals, Boolean(panel || model.shapes?.has(mesh.node)))
      if (mesh.uv) attribute(2, 2, mesh.uv)
      attribute(3, 4, mesh.joints)
      attribute(4, 4, mesh.weights)
      const colors = mesh.colors ? attribute(5, mesh.colors.length / (mesh.positions.length / 3), mesh.colors) : null
      buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices)
      gl.bindVertexArray(null)
      surfaces.push({
        node: mesh.node,
        vao,
        skin,
        palette,
        bones,
        color,
        colors,
        panel,
        strand,
        strandVersion: -1,
        position,
        normal,
        normalMap,
        materialMap,
        normalScale: material.normalTexture ? (material.normalTexture.scale ?? 1) : 0,
        colorUV: textureTransform(pbr.baseColorTexture),
        normalUV: textureTransform(material.normalTexture),
        materialUV: textureTransform(pbr.metallicRoughnessTexture),
        metallic: pbr.metallicFactor ?? 1,
        count: mesh.indices.length,
        tint: pbr.baseColorFactor ?? [1, 1, 1, 1],
        roughness: pbr.roughnessFactor ?? 1,
        twoSided: material.doubleSided,
        cutoff: material.alphaMode === 'MASK' ? (material.alphaCutoff ?? 0.5) : material.alphaMode === 'BLEND' ? -1 : 0
      })
    }
  } catch (error) {
    gl.bindVertexArray(null)
    dispose()
    throw error
  }

  function upload(handle, values) {
    gl.bindBuffer(gl.ARRAY_BUFFER, handle)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, values)
  }
  // Establish opaque depth (including masked locks) before blending the
  // much finer hair fibres, brows, eyelashes and transparent lenses.
  surfaces.sort((a, b) => Number(a.cutoff < 0) - Number(b.cutoff < 0))
  function draw(world, { yaw = 0, elevation = 0.08, distance = 4.55 } = {}, morphs) {
    const width = gl.drawingBufferWidth,
      height = gl.drawingBufferHeight
    const cx = world[hip + 12],
      cz = world[hip + 14]
    const a = Math.sin(yaw),
      b = Math.cos(yaw),
      c = Math.cos(elevation),
      s = Math.sin(elevation)
    const focal = 1 / Math.tan(Math.PI / 12)
    gl.viewport(0, 0, width, height)
    gl.useProgram(shader)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform1i(uniforms.colorMap, 0)
    gl.uniform1i(uniforms.bones, 1)
    gl.uniform1i(uniforms.normalMap, 2)
    gl.uniform1i(uniforms.materialMap, 3)
    gl.uniform3f(uniforms.eye, cx + distance * a * c, 0.96 + distance * s, cz + distance * b * c)
    gl.uniformMatrix3fv(uniforms.camera, false, [b, -a * s, -a * c, 0, c, -s, -a, -b * s, -b * c])
    gl.uniform2f(uniforms.focus, (focal * height) / width, focal)
    gl.uniform2f(uniforms.center, cx, cz)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, surfaces[0].color)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, surfaces[0].bones)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, surfaces[0].normalMap)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, surfaces[0].materialMap)
    gl.uniform1i(uniforms.floorPass, 1)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    gl.uniform1i(uniforms.floorPass, 0)
    gl.vertexAttrib4f(5, 1, 1, 1, 1)
    let blending = false
    for (const surface of surfaces) {
      if (!blending && surface.cutoff < 0) {
        blending = true
        gl.enable(gl.BLEND)
        gl.depthMask(false)
      }
      const { skin, palette, panel } = surface
      gl.bindVertexArray(surface.vao)
      const deformation = panel ?? morphs?.get(surface.node)
      if (surface.strand) {
        if (surface.strandVersion !== surface.strand.version) {
          upload(surface.position, surface.strand.positions)
          surface.strandVersion = surface.strand.version
        }
      } else if (deformation) {
        upload(surface.position, deformation.positions)
        upload(surface.normal, deformation.normals)
      }
      if (surface.twoSided) gl.disable(gl.CULL_FACE)
      else gl.enable(gl.CULL_FACE)
      skinMatrices(skin, cloth.animatedWorld ?? world, palette)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, surface.color)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, surface.bones)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, skin.joints.length, gl.RGBA, gl.FLOAT, palette)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, surface.normalMap)
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, surface.materialMap)
      gl.uniformMatrix3fv(uniforms.colorUV, false, surface.colorUV)
      gl.uniformMatrix3fv(uniforms.normalUV, false, surface.normalUV)
      gl.uniformMatrix3fv(uniforms.materialUV, false, surface.materialUV)
      gl.uniform4fv(uniforms.tint, surface.tint)
      gl.uniform1f(uniforms.cutoff, surface.cutoff)
      gl.uniform1f(uniforms.roughness, surface.roughness)
      gl.uniform1f(uniforms.metallic, surface.metallic)
      gl.uniform1f(uniforms.normalScale, surface.normalScale)
      gl.drawElements(gl.TRIANGLES, surface.count, gl.UNSIGNED_INT, 0)
    }
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
    gl.activeTexture(gl.TEXTURE0)
  }
  return { draw, dispose, surfaces }
}
