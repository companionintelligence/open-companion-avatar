# Human asset sources

The creator package's TypeScript and conversion scripts are [MIT licensed](../LICENSE). The human model data uses the following CC0 assets. No Python code from MPFB runs in the editor.

| Data | Source | Conversion |
| --- | --- | --- |
| Body, rig, weights, UVs and shape targets | [MPFB data at 30c159e](https://github.com/makehumancommunity/mpfb2/tree/30c159e4632ce72a6c0c6ec9650987cf432608cc/src/mpfb/data) and its [asset licence](https://github.com/makehumancommunity/mpfb2/blob/30c159e4632ce72a6c0c6ec9650987cf432608cc/LICENSE.ASSETS.md) | [pack.py](pack.py) extracts the base topology and targets, adapts joint names and packs the data for [the fitted body](../src/realBody.ts). |
| Garments, shoes and brows | [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) from the MakeHuman community | [pack.py](pack.py) retains fitting offsets and masks and resamples material maps. The list at the end of the script identifies each piece. |
| Skin maps | [Sources and bake instructions](skins/README.md) | [Map and cosmetics check](skins/check.mjs) |
| Mouth, expression and speech shapes | [Sources and build instructions](expressions/README.md) | [Expression tests](../src/realExpressions.test.ts) |

The new hair meshes and atlases are generated procedurally. See the [fit and atlas tests](../src/realHair.test.ts). The [picker builder](../demo/portraitProof.mjs) renders each preset and haircut from the model. No reference portraits or motion recordings are needed.

## Reproduce the packed body

Use Python 3 and FFmpeg. Unpack the [system archive](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip) with SHA-256 `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107`. Point the second argument at the directory containing both `clothes` and `eyebrows`. Run from the creator package directory.

```sh
python3 real/pack.py /path/to/mpfb2/src/mpfb/data /path/to/unpacked/system
pnpm test
node demo/portraitProof.mjs
pnpm build
```

See [skin maps](skins/README.md) and [facial shapes](expressions/README.md) for the other two data files. Chromium is needed for the portrait builder. The processed JSON files and picker images ship with the source so a normal build needs none of the upstream archives. [Editor build](../demo/bundle.mjs) · [Rig playback tests](../src/realMotion.test.ts)
