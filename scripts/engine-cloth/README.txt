Live cloth in Three.js

Open index.html in a WebGL 2 browser. Keep demo.js beside it. Everything runs on this device. Turn left and Turn right are Three.js motions created after import. Choose Hold pose to see the effect of the wind alone. Set Fabric to Off to compare ordinary skeletal deformation.

Open a local GLB accepts a Studio export containing version 1 cloth constraints. A recorded take is converted to live cloth as it loads. Adjust the fabric and drag to inspect new poses. The cape uses moving body capsules. The solver checks moving vertices and edges for contact within each garment and between garments. Fitted clothes use a simplified simulation mesh. Fine details and fast motion can still clip.

To integrate the simulation into your own Three.js application, copy CompanionCloth.mjs into the project. The test uses Three.js r182. Use a dedicated loader.

import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { CompanionClothPlugin } from './CompanionCloth.mjs'

const loader = new GLTFLoader().register(CompanionClothPlugin)
const gltf = await loader.parseAsync(await file.arrayBuffer(), '')
scene.add(gltf.scene)
const mixer = gltf.cloth.createMixer()
if (gltf.animations.length) mixer.clipAction(gltf.animations[0]).play()

Call mixer.update(deltaSeconds) before rendering. Choose any new compatible clip with mixer.clipAction(clip).play(). Call gltf.cloth.reset() at hard cuts or seeks. Remove the controller with gltf.cloth.dispose() before disposing the original avatar.

Code is distributed under the included PolyForm Noncommercial 1.0.0 license. Three.js is distributed under the included MIT license. See the avatar credit included with this example.
