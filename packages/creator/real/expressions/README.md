# MakeHuman expression and mouth data

The file `face.json` contains CC0 geometry from the following MakeHuman sources.

- [Extra Targets, revision 7eaba34](https://github.com/makehumancommunity/extra-targets/tree/7eaba3453134385bb5ea9811ef0b33b85b4b556d/assets) by the MakeHuman community. The generated faceunits01 and visemes02 packs are covered by [CC0 1.0](https://github.com/makehumancommunity/extra-targets/blob/7eaba3453134385bb5ea9811ef0b33b85b4b556d/LICENSE). The conversion retains displacements on the skin, lower teeth and tongue helpers.
- [MakeHuman system assets](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip), `teeth_base` crowns and `tongue01`, credited in their source headers to Data Collection AB, Joel Palmius and Jonas Hauquier, CC0 1.0. Archive SHA-256 `b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107`.

To regenerate from the [source zip](https://github.com/makehumancommunity/extra-targets/archive/7eaba3453134385bb5ea9811ef0b33b85b4b556d.zip) and the system archive, run `python3 pack.py extra-targets.zip makehuman_system_assets_cc0.zip`. The script uses the Python standard library. See [the face rig tests](../../src/realExpressions.test.ts) for the data checks.
