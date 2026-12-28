Live cloth in PlayCanvas

Unzip this folder and open index.html in a WebGL 2 browser. Keep demo.js beside it. The example runs offline without installation. Drag to orbit, scroll to zoom or use the Front and Back buttons.

Choose Turn left or Turn right to play PlayCanvas tracks authored after the import. Choose Hold pose and adjust Breeze to see the effect of wind. Set Fabric to Off to compare ordinary skinning. Pause stops the current movement while the cloth settles.

Open a local GLB accepts original Studio exports with embedded version 1 cloth constraints, including recorded takes. The solver uses the current skeleton and body capsules. It has no cloth self-collision. Fast turns and contact poses may clip.

Integrate into your project

Copy CompanionClothPlayCanvas.mjs into a project with PlayCanvas installed. The example was tested with PlayCanvas 2.25.0. It needs the PlayCanvas render component and GLB container loader.

import { loadStudioAvatar } from './CompanionClothPlayCanvas.mjs'

const avatar = await loadStudioAvatar(app, file)
avatar.setBreeze(60)
avatar.play(myAnimTrack)

The file argument can be a File, an ArrayBuffer or a Uint8Array. The controller loads the original take when present and updates with the app. To drive the skeleton from your game's own animation system, pass { autoplay: false } as the third argument. Call avatar.reset() after cuts and avatar.dispose() to remove the avatar.

For a complete native animation example see demo.mjs. The bundled demo.js is built from it and the included source modules. The project code uses the included PolyForm Noncommercial 1.0.0 license. See LICENSE-PlayCanvas.txt for PlayCanvas and Avatar-credit.txt for the example avatar.
