// Standalone entry point. The build embeds the same solver and validation
// as Studio. Only the host's copy of Three.js remains external.
import { AnimationMixer } from 'three'
import { activateCloth } from '../../packages/core/src/components/studio/liveCloth.ts'
import { isGarment } from '../../packages/core/src/components/studio/cloth.ts'

function requireProfile(extras) {
  if (extras?.companionCloth?.version !== 1 || extras?.companionClothSolver?.version !== 1)
    throw new Error('Choose a Studio GLB with embedded version 1 cloth constraints.')
}

// Register on a dedicated GLTFLoader. beforeRoot runs before the parser
// resolves texture and buffer dependencies. Never fetch linked resources.
export function CompanionClothPlugin(parser) {
  return {
    name: 'COMPANION_cloth',
    beforeRoot() {
      const json = parser.json
      if ([...(json.images ?? []), ...(json.buffers ?? [])].some((item) => !item || 'uri' in item))
        return Promise.reject(new Error('External resources are disabled. Choose a self-contained Studio GLB.'))
      requireProfile(json.scenes?.[json.scene ?? 0]?.extras)
    },
    afterRoot(gltf) {
      attachCompanionCloth(gltf)
    }
  }
}

// This entry point also works with an already loaded, unmodified Studio
// GLTF. Call it once per instance before the first animation or render.
export function attachCompanionCloth(gltf) {
  const { scene, animations } = gltf
  requireProfile(scene.userData)
  if (gltf.cloth) throw new Error('This instance already has a cloth controller.')
  const originals = []
  scene.traverse((mesh) => {
    if (!isGarment(mesh)) return
    const { geometry, morphTargetDictionary, morphTargetInfluences, frustumCulled } = mesh
    originals.push({ mesh, geometry, morphTargetDictionary, morphTargetInfluences, frustumCulled })
  })

  function detach() {
    for (const { mesh, ...props } of originals) {
      if (mesh.geometry !== props.geometry) mesh.geometry.dispose()
      Object.assign(mesh, props)
    }
    gltf.animations = animations
    delete gltf.cloth
  }

  let solver
  try {
    // Clones may share geometry with another avatar. Keep authored geometry
    // and recorded garment tracks available if the controller is removed.
    for (const { mesh, geometry } of originals) mesh.geometry = geometry.clone()
    solver = activateCloth(gltf)
  } catch (error) {
    detach()
    throw error
  }

  let mixer
  let disposed = false
  function ready() {
    if (disposed) throw new Error('Cloth controller has been disposed.')
  }

  // A regular AnimationMixer for hosts that want one update call. Hosts
  // with an existing mixer can instead call cloth.update after animation.
  class ClothMixer extends AnimationMixer {
    update(delta) {
      ready()
      super.update(delta)
      solver.update(Math.abs(delta))
      return this
    }
  }

  const controller = {
    get settings() {
      return solver.settings
    },
    createMixer() {
      ready()
      if (!mixer) {
        mixer = new ClothMixer(scene)
        mixer.addEventListener('loop', solver.reset)
      }
      return mixer
    },
    liveClip: solver.liveClip,
    update(seconds) {
      ready()
      solver.update(seconds)
    },
    setFabric(value) {
      ready()
      solver.setFabric(value)
    },
    setBreeze(value) {
      ready()
      solver.setBreeze(value)
    },
    reset() {
      ready()
      solver.reset()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (mixer) {
        mixer.removeEventListener('loop', solver.reset)
        mixer.stopAllAction()
        mixer.uncacheRoot(scene)
      }
      detach()
    }
  }
  gltf.cloth = controller
  return controller
}
