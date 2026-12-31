Live cloth with plain WebGL 2

Unzip this folder and open index.html in a WebGL 2 browser. Keep demo.js beside it. No installation, web server or 3D engine is needed. Use Open a local GLB to load a Studio avatar with cloth enabled. Your files stay on this device.

Try Turn left, Turn right and Shoulder twist. These motion tracks are created after the GLB is loaded. Select Hold pose, move Breeze to 100% and watch the garment from behind. Pause stops the action while the cloth settles. Fabric Off restores ordinary skeletal deformation.

For your own renderer, copy CompanionClothPortable.mjs. It uses standard JavaScript and typed arrays. It runs without WebGL or a DOM. To sample the stored skeleton movement in a render loop.

import { readStudioGLB, createCloth, createPose } from './CompanionClothPortable.mjs'
const model = readStudioGLB(await file.arrayBuffer())
const pose = createPose(model)
const cloth = createCloth(model)

function frame(seconds, deltaSeconds) {
  const world = pose.sample(model.clips[0], seconds)
  const panels = cloth.update(deltaSeconds, world)
  // Stream each panel's positions and normals into the mesh at panel.node.
  // Use the updated hair guides for skinning if the model has them.
  const skinPose = cloth.animatedWorld ?? world
  // Upload positions and normals from pose.morphs by node before skinning.
  return { panels, skinPose, morphs: pose.morphs }
}

For an existing animation system, pass its current node transforms to cloth.update. Use one flat array of column-major 4x4 world matrices, 16 values for every original glTF node, including the root. The original glTF coordinates are in metres with positive Y up. Call cloth.reset() after a cut or seek. Do not drive recorded Cloth_* morphs or cloth spring bones on the same garment. The Play and Pause controls are implemented in demo.mjs. See renderer.mjs for shader and vertex buffer integration.

The example supports original embedded Studio GLBs, base color, normal and metallic-roughness textures and skeletal animation. It checks moving vertices and edges for contact within each garment and between garments. Fitted clothes use a simplified simulation mesh. Fine details and fast motion can still clip. The renderer uses simplified lighting and plays facial morph tracks before applying skinning. See scripts/portable-cloth/test-shapes.mjs in the source repository for sparse target tests. The CPU solver limits catch-up on slow frames. The project code uses the included PolyForm Noncommercial 1.0.0 license. Avatar-credit.txt identifies the example model.
