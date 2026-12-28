Live cloth in Babylon.js

Open index.html in a WebGL 2 browser. Keep demo.js beside it. No package installation or server is needed for this example. Both turns are Babylon.js AnimationGroups created after import. Use Hold pose to see wind on stationary clothing. Pause stops the current movement and allows the fabric to settle. Set Fabric to Off to compare ordinary skeletal deformation.

Open a local GLB accepts an original Studio export with version 1 cloth constraints. The importer removes recorded garment motion and simulates on the current pose. Fast actions may still clip. There is no cloth self-collision.

For your own Babylon.js scene, copy CompanionClothBabylon.mjs into your project with @babylonjs/core and @babylonjs/loaders installed. Tested with 8.56.2. Use this module with the original GLB bytes, a File or an ArrayBuffer.

import { loadStudioAvatar } from './CompanionClothBabylon.mjs'
const avatar = await loadStudioAvatar(scene, file)
avatar.setBreeze(60)
avatar.play(myAnimationGroup)

Bind your group to bones in avatar.container.transformNodes. The component reads the current pose before each render. You can call avatar.reset() after a seek. Call avatar.dispose() when removing the character. New groups created by your code still belong to your project.

Code is distributed under the included PolyForm Noncommercial 1.0.0 license. Babylon.js is distributed under the included Apache 2.0 license. See the avatar credit included with this example.
