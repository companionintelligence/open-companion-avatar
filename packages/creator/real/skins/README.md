# MakeHuman portrait maps

The upstream [MakeHuman system asset pack](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) credits the skins to `makehuman_system`. The original material headers name Data Collection AB, Joel Palmius and Jonas Hauquier, 2020. They released the assets under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The processed skin maps here are also CC0. The tooling uses the creator package's MIT license.

[The bake script](bake.mjs) uses each material's diffuse texture. The upstream names identify the source files. They do not set any avatar's body shape. The script retains the UVs for the head, neck, shoulders and limbs visible with the bundled clothes. It suppresses noise outside the face and estimates tangent-space detail from local brightness contrast inside the face. These are derived OpenGL normal maps. They do not represent measured skin depth. The diffuse maps use sRGB.

## Rebuilding

Use the [system ZIP](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip) with SHA-256 `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107` and the same hm08 `3dobjs/base.obj` used for [the body pack](../pack.py). The OBJ used here has SHA-256 `8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`. The offline packer requires Sharp 0.35.5. The web editor and test do not need Sharp.

From the workspace root with dependencies installed, run the following commands after substituting your input paths.

```sh
NODE_PATH="$PWD/node_modules/.pnpm/node_modules" node packages/creator/real/skins/bake.mjs /path/to/unpacked/system /path/to/3dobjs/base.obj
node packages/creator/real/skins/check.mjs
```

[The browser check](check.mjs) verifies map dimensions, diffuse and normal pairings and upper-knee coverage. It also checks six [cosmetic recipes](../../src/realMakeup.ts) for repeatable edits and canvas state isolation. Pass an optional PNG output path to inspect the face UV crops.
