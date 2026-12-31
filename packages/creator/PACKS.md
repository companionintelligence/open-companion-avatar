# Make a Workshop pack

A pack is one local JSON file. Use it to share a palette and outfit, attach a prop or add a custom garment panel to a standing or seated biped. The [offline browser test](demo/check.mjs) exercises creation, import and removal. The [pack tests](src/community.test.ts) cover file limits, unknown fields and rig compatibility.

## Share an outfit without writing JSON

1. Choose a biped and set its outfit, material and colors. Remove any packs, including disabled layers.
2. In the offline editor, choose **Packs → Create an outfit or accessory → Outfit**. In Studio, use **Outfit → Community packs → Create an outfit pack**. Enter a pack name and public creator credit, then choose a license.
3. Select **Download outfit pack**. The file stores the wardrobe and credits with an empty `parts` array. Face, skin, body and hair settings stay with the character.
4. Select another biped and choose **Open pack or stack** in the editor or **Open pack JSON** in Studio to try it on.

For a starting point with accessories, select one of the sample packs and choose **Save pack**. Edit that file locally to add or change parts. [Outfit download and import test](demo/check.mjs)

## Build an accessory in the offline editor

Choose **Packs → Create an outfit or accessory → Accessory**. Enter your pack name, public credit and license. Choose **Add accessory** to attach a pin. Pick a shape, attachment, finish and tint. Changing the attachment resets the offset to a starting point for that joint. Use the three axes to adjust size and offset in millimetres, then set rotation in degrees. Rotate the avatar to check the fit. [Accessory browser test](demo/check.mjs)

Choose **Download accessory** to share that part, or **Done** to keep editing your character. **Edit** reopens single primitive parts made with this tool. To assemble a multi-part accessory, add another layer and save the stack. For indexed geometry or several parts in one file, use the [custom panel example](#try-a-custom-panel). [Editor checks](demo/check.mjs)

## Combine packs

Try **Alpine courier** with **Studio headphones**. Switch either layer off to compare looks. Use the up and down buttons to change order. The last enabled pack that supplies a wardrobe sets the outfit, finish and clothing colors. An accessory by itself leaves manual color edits alone. Two accessories can occupy the same slot, so check for overlaps. [Layer and material tests](src/community.test.ts)

- Switch off a wardrobe to return to the preceding enabled wardrobe. With all wardrobes disabled the editor uses the starting outfit saved when the wardrobe was added. Older single-pack recipes may only have the applied colors.
- **Remove** drops a layer. If no wardrobe remains, the current outfit and colors stay editable. **Undo** in the offline editor restores the earlier design.
- **Save pack** downloads one pack. **Save stack** appears with two or more packs. It shares the ordered packs, credits and enabled states. **Save recipe** also includes your character, current colors and edits.
- Opening a single pack adds it to the list. Reopening an identical pack enables it. Opening a stack replaces the current list. [Import and export checks](demo/check.mjs) · [Compatibility checks](src/community.test.ts)

### Stack JSON

Use `version: 1`, `rig: "workshop-biped"` and a `packs` array of one to eight complete pack objects. Optional `disabledPacks` holds unique zero-based indexes into that array. The entire stack must fit within 128 KiB, including disabled packs. The validator reserves space for all disabled indexes in the compact representation. Each individual pack still follows the file rules below. [Stack validator and tests](src/community.test.ts)

Editable recipes keep the first layer in `pack` and any further entries in `layers`. They may also include `disabledPacks` and the starting wardrobe in `packBase`. Original single-pack recipes remain readable. [Compatibility tests](src/community.test.ts)

## Try a custom panel

Save the following as `pennant.pack.json` and open it on **Person**. The panel spans the spine, with a metallic clasp on the upper chest. Change **Colors → Accent** to recolor the panel. Use **Walk** or **Wave** to see the top and bottom move with different joints. This example uses the same binding as the custom garment test in [community.test.ts](src/community.test.ts).

```json
{
  "version": 1,
  "rig": "workshop-biped",
  "name": "Pennant",
  "author": "Avatar Workshop contributors",
  "source": "Avatar Workshop pack guide",
  "license": "MIT",
  "wardrobe": {
    "outfit": "tunic",
    "material": "woven",
    "top": "#14384a",
    "bottom": "#302e47",
    "shoes": "#503334",
    "accent": "#df7745"
  },
  "parts": [
    {
      "slot": "torso",
      "shape": "mesh",
      "offset": [0, 0, 0.158],
      "size": [0.095, 0.18, 0.03],
      "rotate": [0, 0, 0],
      "color": "accent",
      "material": "satin",
      "vertices": [
        [-1, 1, -0.75], [0, 1, 0], [1, 1, -0.75],
        [-0.85, 0, -0.55], [0, 0, 0], [0.85, 0, -0.55],
        [0, -1, 0]
      ],
      "triangles": [
        [3, 4, 0], [0, 4, 1], [4, 5, 1],
        [1, 5, 2], [6, 4, 3], [6, 5, 4]
      ]
    },
    {
      "slot": "chest",
      "shape": "cylinder",
      "offset": [0, 0.045, 0.027],
      "size": [0.054, 0.015, 0.054],
      "rotate": [90, 0, 0],
      "color": "#f4c66e",
      "material": "metal"
    }
  ]
}
```

## File rules

The [validator and bundled examples](src/packs.ts) define the format. The [validation tests](src/community.test.ts) include malformed parts, invalid triangles and oversized input.

- Use UTF-8 JSON up to 128 KiB (131,072 bytes), including whitespace. The compact serialization must also fit. Unknown keys are rejected at every level. Use only inline geometry and colors. The format has no scripts, texture URLs or external files.
- Set `version` to the number `1` and `rig` to `workshop-biped`. Supply `name`, `author` and `source` as nonblank strings of up to 100 UTF-16 code units each. Allowed characters are Unicode letters, marks, numbers, ordinary spaces and `._@(),'&+-`. Use a short collection name or identifier for the source.
- Set `license` to `MIT`, `CC0-1.0` or `CC-BY-4.0`. Use the actual author, source and license for your work.
- Always include `parts`, an array of up to 32 objects. It may be empty when `wardrobe` is present. Omit `wardrobe` to leave the wearer's existing outfit and palette alone.
- A wardrobe needs all six fields shown above. Choose `hoodie`, `flight`, `tunic` or `jacket` for the outfit. Supply four six-digit sRGB colors with a leading `#` and one material.

Each part requires `slot`, `shape`, `offset`, `size`, `rotate` and `color`. A part can override `material`. The following dimensions use the neutral biped before height scaling. See [geometry construction](src/materials.ts) and the [garment binding test](src/community.test.ts).

| Field | Meaning |
| --- | --- |
| `offset` | XYZ displacement from the slot anchor, in metres. Each value ranges from −0.8 to 0.8. |
| `size` | XYZ scale, 0.001 to 1.5 per axis. A unit box fills −0.5 to 0.5. The example mesh spans −1 to 1 on X, so its neutral width is twice 0.095 m. |
| `rotate` | XYZ Euler angles in degrees, each from −360 to 360. Scale applies before rotation, then translation. |
| `shape` | `box`, `orb`, `cylinder`, `cone`, `ring` or `mesh`. Cylinders and cones point along Y. Rings lie in the XY plane. |
| `color` | A fixed `#rrggbb` or a live reference to `top`, `bottom`, `shoes` or `accent`. |
| `material` | `matte`, `woven`, `satin` or `metal`. Omit to follow the outfit material, which defaults to woven. |

Only `mesh` requires and permits `vertices` and `triangles`. Provide 3–1,024 XYZ triples with each component in [−1, 1], and 1–2,048 triples of zero-based integer vertex indices. The cross product of two triangle edges must have length greater than `1e-6` before scaling. Keep winding consistent. The generator builds flat, double-sided facets. It generates the woven texture in a browser with canvas image support. The Node batch tool keeps the material properties without this texture. [Mesh and material tests](src/community.test.ts) · [Node export tests](src/creator.test.ts)

## Place and fit parts

Author against the T-pose in metres, with +Y up, +Z toward the front and +X toward the character's left. The table lists the neutral anchors used by [the fitter](src/materials.ts) and [biped skeleton](src/bodyRig.ts). Body proportions adjust the fit before animation. See the [width and spine tests](src/community.test.ts) and [body tests](src/body.test.ts).

| Slot | Neutral anchor (X, Y, Z) | Follows |
| --- | --- | --- |
| `head` | 0, 1.59, 0 | Head, scaled by head size |
| `neck` | 0, 1.313, 0 | Neck |
| `chest` | 0, 1.176, 0.135 | Upper chest |
| `back` | 0, 1.133, −0.122 | Upper chest |
| `torso` | 0, 1.08, 0 | Hips through upper chest, weighted by vertex height |
| `waist` | 0, 0.882, 0 | Hips |
| `leftHand`, `rightHand` | Corresponding wrist joint | Hand |

Use `torso` for flexible panels. Add horizontal rows of vertices where you want the fabric to bend. Every other slot follows a single joint. Pack parts layer over the base clothing and use skeletal deformation. Check side views, extreme shapes and seated poses for gaps or clipping. [Panel test](src/community.test.ts) · [Seating tests](src/chair.test.ts)

## Apply, save and share

```js
import { starter, importPacks, editPack, stackFor, packsFor, creditForPacks } from './dist/creator.mjs'

const dressed = await importPacks(starter('elf'), file) // A browser File
const reordered = packsFor(dressed).length > 1 ? editPack(dressed, 0, 'down') : dressed
const stackJson = JSON.stringify(stackFor(reordered))
const credits = creditForPacks(reordered)
```

Use `readPack(file)` for a single pack. `withPack(recipe, pack)` adds it and `withPack(recipe, undefined)` clears every layer. `editPack` accepts `up`, `down`, `toggle` and `remove`. For rendering, `combinedPack(recipe)` flattens only enabled parts in order. Keep each original credit by sharing the stack. [Pack tests](src/community.test.ts) · [Browser checks](demo/check.mjs)

Pack credits are public. The exporter writes each name, author, source and license to GLB `asset.copyright` and VRM `meta.thirdPartyLicenses`. **Disabled packs still travel inside the editable recipe and its exported scene metadata.** Remove any layer you want to leave out before sharing. Keep original notices and any additional credit information alongside shared files, including PNGs. Check permission to share and modify each component before choosing VRM permissions. A valid JSON file cannot establish ownership. [GLB credit check](demo/check.mjs) · [VRM writer](src/vrm.ts) · [Workshop license](LICENSE)
