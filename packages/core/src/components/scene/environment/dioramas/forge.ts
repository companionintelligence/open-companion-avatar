import * as T from 'three'
import type { Kit, V } from './kit'
import type { Scan } from './worldAssets'

// The five Forge exports each have one indexed primitive in metres. Preserve
// their local origin so effects can attach to actual nozzles, windows and limbs.
export function landmark(k: Kit, name: Extract<Scan, `forge_${string}`>, at: V, scale: number, yaw = 0) {
  const root = k.add(new T.Group(), at)
  root.rotation.y = yaw
  root.scale.setScalar(scale)
  root.name = name
  k.assets?.scans.get(name)?.traverse(part => {
    if (!(part instanceof T.Mesh)) return
    const stone = name === 'forge_portal'
    const wood = name === 'forge_lightning'
    const alloy = name === 'forge_warp'
    const material = new T.MeshStandardMaterial({
      vertexColors: true, side: T.DoubleSide, roughness: alloy ? .41 : .79, metalness: alloy ? .43 : .04,
      map: stone ? k.assets!.stone : null,
      color: wood ? '#765a51' : '#ffffff',
      normalMap: stone ? k.assets!.relief : wood ? k.assets!.grain : null,
      normalScale: new T.Vector2(.64, .64)
    })
    if (stone) {
      material.color.setRGB(2.17,2.32,2.42)
      // Weather the projecting face of the stones and collect moss on the
      // upper surfaces. The texture is sampled in the wall's own space.
      material.customProgramCacheKey = () => name
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          float moss = texture2D(map,vMapUv*.23).r;
          float ledge = max(0.,dot(normalize(vNormal),viewMatrix[1].xyz));
          float cover = smoothstep(.11,.36,moss+.24*ledge);
          diffuseColor.rgb *= mix(vec3(.85,.91,1.),vec3(.31,.61,.22),cover);
        `)
      }
    }
    if (alloy || name === 'forge_frost') {
      // Cabin glass and engine cores have a separate emission response. Keep
      // the lit wood and the hull on the same draw as their windows.
      material.customProgramCacheKey = () => name
      material.onBeforeCompile = shader => {
        const emission = alloy
          ? 'vec3(.12,.43,1.) * smoothstep(.94,1.,vColor.b) * 2.2'
          : 'vec3(1.,.39,.086) * step(.96,vColor.r) * 2.8'
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
          'totalEmissiveRadiance += ' + emission + ';')
      }
    }
    const mesh = new T.Mesh(part.geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    k.borrowed.add(part.geometry)
  })
  return root
}
