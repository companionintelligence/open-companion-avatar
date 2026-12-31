#!/usr/bin/env node
/**
 * Stage Pocket Avatar 1.5.1 for useAssets('/pocket/files/'). This is an
 * explicit step in Pages and container builds. Local builds stay offline.
 *
 *   node scripts/pocket-avatar.mjs            # Mara, af_heart, photo portraits
 *   node scripts/pocket-avatar.mjs --vision   # also LFM2.5-VL-450M and TinyASR
 *   node scripts/pocket-avatar.mjs --vision --check  # offline integrity check
 *
 * For the optional model, review the LFM Open License before hosting it:
 * https://huggingface.co/LiquidAI/LFM2.5-VL-450M/blob/main/LICENSE
 * Keep the SDK's built-in attribution and serve all included license files.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const {
  values: { check, vision: includeVision, pages },
} = parseArgs({
  options: { check: { type: "boolean" }, vision: { type: "boolean" }, pages: { type: "boolean" } },
});
if (pages && !process.env.CF_PAGES) process.exit(0);
const vision = pages || includeVision;
const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "apps/web/public/pocket");
const sdk =
  "https://raw.githubusercontent.com/kerpopule/pocket-avatar/eed577803b3554be3f8d7b0669394bf0a89e678d/";
const hub = "https://huggingface.co/";
const cdn = "https://cdn.jsdelivr.net/";
const brain = "files/makers/brain/LFM2.5-VL-450M-ONNX/";
const tiny =
  hub +
  "TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/";
const sources = {
  ears: [tiny + "models/", "files/makers/ears/"],
  tiny: [tiny, "files/makers/ears/"],
  silero: [
    "https://raw.githubusercontent.com/snakers4/silero-vad/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4/",
    "files/makers/ears/silero/",
  ],
  sdk: [sdk, ""],
  dist: [sdk + "dist/", ""],
  pocket: [
    hub +
      "darlow/pocket-avatar/resolve/4ce2ebf116e04bc211400c10c00ddea5a537ee3b/",
    "files/",
  ],
  face: [
    hub +
      "suryatmodulus/talkinghead/resolve/bbd89cb39ad00effeb7c83511fb03611d59d0640/",
    "files/makers/face/",
  ],
  pyodide: [cdn + "pyodide/v0.29.0/full/", "files/photo/run/"],
  mediapipe: [
    cdn + "npm/@mediapipe/tasks-vision@1.2.3/wasm/",
    "files/photo/run/",
  ],
  ort: [cdn + "npm/onnxruntime-web@1.31.1/dist/", "files/photo/run/"],
  brain: [
    hub +
      "onnx-community/LFM2.5-VL-450M-ONNX/resolve/24e63007ff1aaafbde27c89eb01a0513f4f61482/",
    brain,
  ],
  liquid: [
    hub +
      "LiquidAI/LFM2.5-VL-450M/resolve/fc6221ca597f3315e4f82fc2df606783267b34ba/",
    brain,
  ],
};

// Group, source, relative path, bytes, SHA-256. Cross-checked against the
// pinned release's src/photo/{files,one,own}.ts, src/speech/nano/files.ts
// src/speech/ears.ts and src/brain/files.json. Include both JSPI and Asyncify.
const manifest = `
base dist assets/assets-CdsJ0wBk.js 636 3df90803392ea7b7fade3291c7c3f5f92af817985b69f943d917a106b3acf9d2
base dist assets/ears-BtlQSu0E.js 3445 eb46c2b604398fb7aa51fb6209e1245c3977855a7f2d2c76ae47f6476b683b7e
base dist assets/keep.worker-CWBpwTbn.js 4905 bfb6163994b938b874439a7c0f938623ad7d383fd65fd08a436890cc8a64ae0e
base dist assets/mouth.worker-CCKpJ6zp.js 29577 bd1b5ec41cd1f24ed68e3e04cfa44c8fdcdc420f5ca73d38f5a79644dcca5df3
base dist assets/nano-0IiatWPF.js 130704 ee1e97edcad91683e47f64d5ec2726a92147028a3e666f2ba4a04ec116bb6ee6
base dist assets/nets.worker-CzumNDos.js 204616 f90b953cb4a52d7a72a5e3f20b71bfe9984bc1092be18d7943d9d16538c144ad
base dist assets/ort-wasm-simd-threaded-BQEwRJxj.mjs 24780 95d79d87eae5c90c8913d3c86f7636fdf82227273fa5178c139e54803d14f15c
base dist assets/ort-wasm-simd-threaded.asyncify-B37U-3fQ.mjs 53499 142ccf540ab1397a4de0ffc0a492a7099b8d2d645f9659c8d54feeba019128c7
base dist assets/ort-wasm-simd-threaded.jspi-B1orVI3F.mjs 51363 cc5cde0e17067e24b9b8248f85e54239f783f191fbea4cbb819edbd0c9f5fabb
base dist assets/ort.jspi.bundle.min-ChusgOoc.js 118489 553d39d5007c828a4fbf459baf3340fa2dd1ecc942abf228ba4f9713a249739d
base dist assets/ort.jspi.bundle.min-DF5Yrb3K.js 118489 9bc99be05db95b6265098919341a2305e25ddc06461168013cc1da1a09ee62d3
base dist assets/ort.webgpu.bundle.min-CabSjrm1.js 120311 93523f89f190c606920279ec327e85cb98dc65627c88734934175f63b7b5533a
base dist assets/ort.webgpu.bundle.min-D9QQZohK.js 120311 fab91f3c4eeeacd29656dbb1406fa286424f7a40da1146ad66e426cff59de536
base dist assets/rolldown-runtime-CAoDHAWh.js 621 2c607b91b946612db4fe8add9b595b80be07ac730f8080f2ef4d87498fca996f
base dist assets/rolldown-runtime-I1t7kcUN.js 418 f41e72321e98bcc0bf80ace385ef34c902f53b83b77c847290c7cffb2539ba85
base dist assets/think-DMe2WNwu.js 500922 1c0e0e28eef472b7de865eba35c529cd63a16e47e83b7ab30befc250e69570a1
base dist assets/tinyasr-CAawvuUn.wasm 885977 feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7
base dist assets/tinyasr-relaxed-Be0lUK3j.wasm 881201 02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d
base dist assets/worker-DF1g1KN3.js 188 babf20d37e49be367a963a6a613bbf6435b4b212c7bfe93fe61c4b6a9b14f744
base dist pocket-avatar.js 246839 6fb5591400b347b4efb4302a5c10172965c7a376052105a9862f1621f8c858ce
base face common/defaults.json 3175 29b34cb72dbfef8278863f91a2b400dcf80a9c77bebcfbe0f04e98933245c530
base face common/defaults.npz 24830 a3782863b8a9137b609bda20c522c836c1e8a3cdc6d5207a420849cd4e22439f
base face common/face_landmarker.task 3758596 64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff
base face web/stitch.onnx 192562 6a1bca1fb68dce95ab665b071540b20feb46045d84ebd1a7c4c0c6786cc975d3
base mediapipe vision_wasm_internal.js 336624 2aa5fd3fdd3d8208cd7587df0bb19fb6925c4ea16a76dd025aedc1f64d6a6309
base mediapipe vision_wasm_internal.wasm 14665716 225bc06c0f51a9cf31fea0e9e0b0243e9e01fb5ef332cc1a7fa6656dbdfdaabf
base ort ort-wasm-simd-threaded.asyncify.wasm 28747738 ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec
base ort ort-wasm-simd-threaded.jspi.wasm 17920659 b89a3efceeb6df2ba29a66fef59f48fd7b7c22a62af54c3cfe05e63863a07fd5
base ort ort-wasm-simd-threaded.wasm 14848852 4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d
base pocket LICENSE 11358 cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30
base pocket MODEL-LICENSE.md 901 8ed48b1c82b4ba22a5d9ccd29547a240cb53fe3b68aac42ab13425e452598b9e
base pocket NOTICE 273 c62d5afea57e4843f50815944618e4f48ea2b9e926eca8b689b46c4ed5ec3143
base pocket people/mara-big.jpg 300079 e410b975526d459907b35c74219f23b9736aba03e7e71c754493582a02525d9a
base pocket people/mara-share.webp 52008 49f4f0c8ee75ab3f32a85e426017791c7b980ce802fcb075cdcf9e801d9caa64
base pocket photo/LICENSE.txt 11356 43070e2d4e532684de521b885f385d0841030efa2b1a20bafb76133a5e1379c1
base pocket photo/NOTICE.txt 5026 8c4e0ead736100bdc5bb8a0933669459660ee0b05306f7f61e645f717bcee8f9
base pocket photo/m/cut.tflite 249537 191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b
base pocket photo/m/mara-e3b66bc2.data 5488428 e3b66bc29c19d5cfb2b5bc502a6a07c476fdd93923bb6bdc1952e90b07337f5a
base pocket photo/m/mara-e3b66bc2.json 5745 4cb152569289373691ba23c2a3649004c6c4b241f95f6cff9d6b66dcdeeed85a
base pocket photo/m/mouth-8c9e3190.json 11329 8c9e3190dcf00d6bca133a39ed9510199d4e562a105c452635b6ca6bbd1cc9d6
base pocket photo/m/mouth.data 2514580 2c4e6ddcdb0aa3c2a670b4168981b2dbf382af162d9b590192e68f8a00b45f66
base pocket photo/m/moves-5a6ef272.onnx 8551032 5a6ef2726e3983113683c93842ba86e2dd7f9c6e7036b04a3de5b8aac4ad6865
base pocket photo/m/one-2c3ffa1b.data 2139136 2c3ffa1b0fd55c6df8d9ed79273c3e77ea0a9524138a4eed0eb85fba4885ac46
base pocket photo/m/one-6055d231.json 5707 6055d2318ada70346282ea435e5b76d83d0944b81ef2eecf3cfcdd90cd83f84a
base pocket photo/py/acting.py 10726 16cd4851f2c52700dc4934a3c831b3ef8be8096c34d9b964d20f27a96c92e35e
base pocket photo/py/ampixa_talkinghead/__init__.py 615 7ecab5e4f51053827a40c3d6e708a73dd7e0d5eed74aef8d5c412ebf59539ea6
base pocket photo/py/ampixa_talkinghead/_compositor.py 9133 a3cdeb8dfb7c87f007130e9b87444e3fd03a735bb4143c467f0facf1770d85dc
base pocket photo/py/ampixa_talkinghead/detector.py 2714 fa03a55c23c60644da2bd2f33af686ca4898b8ab1d3adae07fdae6daccb9fa72
base pocket photo/py/ampixa_talkinghead/gestures.py 3256 c1edfa6a5dc79d9e82a236fafbc9439eb2a8e52602fdb6c4d134de487a5b9e65
base pocket photo/py/ampixa_talkinghead/mp203_index.json 1182 47ed90b9708c3cfaeb7f63fad4188a895a4b64445f810fe8fbecdba6cf2f4e6a
base pocket photo/py/ampixa_talkinghead/ops/__init__.py 0 e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
base pocket photo/py/ampixa_talkinghead/ops/audio2motion.py 6254 0ecff3cfbdb882e7c5338bfd50d1a6ae4f7f6f567ba71cedfb71dad8536ae86c
base pocket photo/py/ampixa_talkinghead/ops/condition_handler.py 5984 f3e38fa53c48aa3745b26dafae4140ae268091062a5201484996a6cd649da8f2
base pocket photo/py/ampixa_talkinghead/ops/crop.py 14240 21e1def93de166528758731083c060ec53f7aa1352747e842bcbf518147fe980
base pocket photo/py/ampixa_talkinghead/ops/eye_info.py 3585 ba94575934121e98e39d530ba32a396f7bae5a263a97f15d3779c0bfb622c698
base pocket photo/py/ampixa_talkinghead/ops/get_mask.py 2226 e5f5736ae4f9ab3a5d33fff16ca5945e4bb8e995033c4f6f2a74bd73027791f5
base pocket photo/py/ampixa_talkinghead/ops/motion_stitch.py 14893 1299e52b4bf37788692dc3655b49b0571a1f0b05eb0932fb247501e752cc5d0d
base pocket photo/py/ampixa_talkinghead/ops/smooth.py 909 2a6eddca5c326ae15271b7a720036063e5ac5b92d21ff9b8d1c71a01423d955e
base pocket photo/py/ampixa_talkinghead/weights.py 2771 f903a54844986d98fae44d550fcc9e508d2f44d8658840847250e73a5abc7d53
base pocket photo/py/mouth.py 6919 ebaaa9e7980254e54182d5d7445c8994d04633b68599c698b8b9fdb680a2844a
base pocket photo/py/photo_avatar.py 27976 932d53ecd6b52af97415aaedabc7c335ba83e56ad6c9d07430a1324b1641dab4
base pocket speech/af_heart-6d34e9e7.bin 261120 6d34e9e7f7a27b160a1575b6ca58ca72f1cc205ce527c2467fc577fde3889a9e
base pocket speech/config-9b754ca9.json 2812 9b754ca926a551f27bd6f000b8aa7bd91ecaa677ebabaded57d39569d079ac0a
base pocket speech/decoder-8b0f87ce.onnx 699709 8b0f87ce781e685aa0a0b77c1bd914056bd76ae36015540692b3fcc160c13c3d
base pocket speech/decoder_data-0c4ae0c9.onnx 10538520 0c4ae0c94659aeefbcac0f89d6a277ec13f5a43b906767b8f04e5d75dbdf2774
base pocket speech/g2p_dec-d5cbdbf9.onnx 21047 d5cbdbf90bf8c2aabc0e2d86a0c4f5da258c912c0a4bdb0afb8a8dd9abda7f93
base pocket speech/g2p_dec_data-6bf5ff3b.onnx 1730856 6bf5ff3b1ea48e2ac99da9d2df54b5a9ce7a9a9acb572cee16822c66b287b11c
base pocket speech/g2p_enc-d103811b.onnx 15108 d103811bc0a7cbfbd336e0fe67cba18ac40f80aa645181380eedf1c9d3d57cca
base pocket speech/g2p_enc_data-1a4ee47c.onnx 1609728 1a4ee47cf491aab5b89198c3db6a70bede83acfa62b1bdba34c59e87111e9951
base pocket speech/lexicon_us-654a407e.bin 1385785 654a407e7b485982807cad5f521f9313c6f24c57a322b29cfe71a12de935a4b1
base pocket speech/tagger-27aa3bf2.onnx 114942 27aa3bf2ef69dd9da00aac56f56dfaecf5dec52f5157bd46f31e3982ace70c2e
base pocket speech/tagger_data-8cebfb04.onnx 6281856 8cebfb04d4122a0548636e032d36c78fcbebf0b676300f3e4b211550b4cd2761
base pocket speech/text_encoder-c6f57777.onnx 406025 c6f57777344433d69696e90854cea92ea95ef38256a5088d4279b9f258ec9e1f
base pocket speech/text_encoder_data-95816a17.onnx 5803008 95816a1791695af0b566b8c9ff4adb6890d19c372154b21b9e54649e2e785b52
base pocket speech/text_frames-161e9b1d.onnx 109725 161e9b1d400aa2ae4d52849f1851d4276200fda04893fc4cc0dfa159fb6c839a
base pocket speech/text_frames_data-19ce2c56.onnx 273664 19ce2c56e8f990d74da1c50d051b840e9ab4dc15e0dcf2ff4be87c46fde40327
base pocket speech/words_tagger-0298b01f.json 521 0298b01f19d2a6b54e3c7d52a372b9d16eafcfe41a8ea1dd1f5ee84867c8376a
base pocket speech/words_tokenizer-a77a7cd7.json 284979 a77a7cd75d30205d793974c1f0630480d56c3f710fa43256dbb17861ea812202
base pocket words.txt 2100094 af06d515373fd9f168834925f486918dbac6317becfc2242ef82e32828a0f346
base pyodide numpy-2.2.5-cp313-cp313-pyodide_2025_0_wasm32.whl 3110297 2ca46b70661caea8f9f8089d22495c7a24c120fc5881e68934ac3a04d3fc8a02
base pyodide opencv_python-4.11.0.86-cp313-cp313-pyodide_2025_0_wasm32.whl 11772878 040130af91ffaf972cab43918e7c5770417ed6306a9de983d8026a5d132e3eeb
base pyodide pyodide-lock.json 114535 701557726114e9a968d2088153414b2f126b8631aa734ed98eaf1797d4e4d087
base pyodide pyodide.asm.js 1074248 f1e70077bd701757b2798fc57f540fe39cf23d36ee5cd7c1a9b3a6f35cf500a7
base pyodide pyodide.asm.wasm 8647609 615172c6b2f5efe53e41d0201a98eb37c1f3aa7675d11cb06b6079b3a6b2bef5
base pyodide pyodide.mjs 17616 31afa960fdf68333de6f3f0513bad154495c8fc635a66b7e58ab9cf356a76501
base pyodide python_stdlib.zip 2423414 e389fbdc394a00d31ff0624386c9e3e52e04727130ac73597a99c477afe4f1ca
base sdk CREDIT.md 992 c1fbe2a5f122df0a57e52fbc4619c1340351774808c5346fa07ef7957967ef61
base sdk LICENSE 11358 cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30
base sdk MODEL-LICENSE.md 901 8ed48b1c82b4ba22a5d9ccd29547a240cb53fe3b68aac42ab13425e452598b9e
base sdk NOTICE 273 c62d5afea57e4843f50815944618e4f48ea2b9e926eca8b689b46c4ed5ec3143
base sdk THIRD_PARTY.md 7930 89b07b2e788ce89a4edfbdff81457c511d1e059f97e0a59205cd88f726a9e55e
photo face web/motion_extractor.onnx 32951664 346ad6bf7b8cd83b246db9813674934595c71bb6b895fbb7ee63f72bda5f0d7c
photo pocket photo/m/face.data 68212296 e645f657f65d923d93564cfb35ec931224a93be6b16d26dee110add033403e59
photo pocket photo/m/face.json 10143 86579c21467b15da9e861bf6408b8e12b208564752edc619bc4e2a632b1ae56f
photo pocket photo/m/look.data 4813184 6197bf28c3ac1437f8190a1c35fdc27008ecb1387d9a06b20cdbfd594c44f98c
photo pocket photo/m/look.onnx 26403 a2703779235bbfc1b984d5e23c8afc9866d9c504169189c720c25c1e36c3e3ea
photo pocket photo/m/reader-0e9d5456.onnx 17047360 0e9d54565974a11425b25c23e0ac5d8cf428ee85eebc1bed1f101ab3b2e9ded3
vision brain README.md 9550 f64f2bc1fac67ff8ae20aa67698e14d842defb3d2c86b5bdd7b085cf41dd5d5f
vision brain chat_template.jinja 3836 309e586e2eda3d7f2db1e2a045bfb07f4c83798b23f7ac587954426302d508e9
vision brain config.json 2637 66e60e8a4e140bcd46d09a65342287982131443ce12496bd2478cec2b1d8fd14
vision brain generation_config.json 136 90783ccbe100f9169a9cfa588d7bff8819e2de015642f1af13cd46bf06b2a6f1
vision brain onnx/decoder_model_merged_q4f16.onnx 187056 7240383efa592695733484b1e4ec4c0474a652d445280c748baf10b51eceacb8
vision brain onnx/decoder_model_merged_q4f16.onnx_data 221411328 a93e7fc1821e8aaefc33d30af4299411cf0490456d769795bd30db00cb38be95
vision brain onnx/embed_tokens_q4f16.onnx 1060 8b0b2f8ce26a383d2064bac1949f0fee763dfc5625efa6b15166f6b115f23836
vision brain onnx/embed_tokens_q4f16.onnx_data 38797312 57b12507e5ad10435ae86ff73a7b2ea47119009d63706f3f843c4653b297152a
vision brain onnx/vision_encoder_q4f16.onnx 186719 3b3c649be161ac04196dccf17a6dacbbc5bba27d305dc76df541da971a04b938
vision brain onnx/vision_encoder_q4f16.onnx_data 55330304 22cafaabfa07020c4426962e2c71aff05fd53b63af971bbbcf094f5cf7c9af07
vision brain preprocessor_config.json 729 c38f1a6b18858bb57cfc087ea36cad473bdf9b9cce46a04ed991a82b1ff024bb
vision brain processor_config.json 824 c70448272e6c85a2bf3f3d55359f07e070b746e9f4c7c6271724d8955fac385b
vision brain tokenizer.json 3297554 d3f7877aa8c9ce603604f2cf78c280c24d8b6087c24669610f3391bcd3f703cf
vision brain tokenizer_config.json 5440 cafbd63d001d1d7c815a6d588b26963b6ea51dade224959e2f4203dcc1dd17d8
vision liquid LICENSE 10574 4d28ca14dedc0b3d0fcc2b3339f0e79931faa33874f3d24f522183a8fc70068c
vision ears en-es-it-pt.tzf.gz 32201841 7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20
vision ears silero_vad.onnx.gz 1936861 4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13
vision tiny LICENSE 11357 58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd
vision silero LICENSE 1075 2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b
`
  .trim()
  .split("\n")
  .map((row) => {
    const [group, source, path, bytes, digest] = row.split(" ");
    const [origin, folder] = sources[source];
    return {
      group,
      // Vite and some proxies set Content-Encoding on .gz paths. TinyASR
      // checks the compressed bytes and then performs its own decompression.
      path: folder + path + (source === "ears" ? ".bin" : ""),
      url: origin + path,
      size: Number(bytes),
      digest,
    };
  });

// Independent output pins. Never install an unmodified SDK fallback or
// bless a previously installed file merely because its size is correct.
const localCopies = new Map([
  [
    "files/photo/run/pyodide.mjs",
    {
      size: 17692,
      digest:
        "3a4aade6f549591fce812da0166c280591dd0f32c0223db8ceb67526a8b4ace8",
    },
  ],
  [
    "files/photo/py/ampixa_talkinghead/weights.py",
    {
      size: 671,
      digest:
        "9e7907754ad57602034a27fdced9bdefa0798077caafbcac09c7df634b12344f",
    },
  ],
  [
    "pocket-avatar.js",
    {
      size: 246695,
      digest:
        "abf6bd10033cc543098de798c2412166d9f346cec27af37e853efc1aa56e26e4",
    },
  ],
  [
    "assets/assets-CdsJ0wBk.js",
    {
      size: 623,
      digest:
        "ce7995cad7a5fc628ddf4cee24775b8e1d85684e4fc32f5267640562369a4f20",
    },
  ],
  [
    "assets/ears-BtlQSu0E.js",
    {
      size: 3287,
      digest:
        "12df781d9b0eea95278483e7409bf2234fd7f781b024dd18a0ce1dafd9621371",
    },
  ],
  [
    "assets/mouth.worker-CCKpJ6zp.js",
    {
      size: 29345,
      digest:
        "5385429e1cd039e2f8c0245dc6700939bcbf0a555db10aaf96ef82dda2131a31",
    },
  ],
  [
    "assets/nano-0IiatWPF.js",
    {
      size: 130691,
      digest:
        "4d0cc3960737a8e77a04f4675cd919cd90368fe4d0a3dcf56ab8dcb16bae21d9",
    },
  ],
  [
    "assets/nets.worker-CzumNDos.js",
    {
      size: 204384,
      digest:
        "eed384bad7e8418177e5e529c15f64f48cfa56e38080b16dfd716aba8570a533",
    },
  ],
  [
    "assets/think-DMe2WNwu.js",
    {
      size: 501013,
      digest:
        "bccabecdb65b27b2b5a3aa047483cfc00dda8749869df68a2f0f1c24d771fe52",
    },
  ],
]);
const pyodideSize = localCopies.get("files/photo/run/pyodide.mjs").size;
// The SDK embeds fallback bases in every worker. Even without useAssets()
// they must stay on this origin. Keep the virtual /resolve/ paths used by
// Transformers' in-process cache, and leave documentation and credits intact.
function localize(path, text) {
  if (path.endsWith("weights.py")) {
    return (
      "# Modified by Companion Intelligence. Use local weights only.\n" +
      text
        .slice(text.indexOf("import os"), text.indexOf("def _download"))
        .replace(/log = .*\n|HF_(REPO|REVISION) = .*\n/g, "")
        .replace(
          "root = _download(rel)",
          'raise FileNotFoundError("Local weights required")',
        )
    );
  }
  const base = "${location.origin}/pocket/files/";
  const run = base + "photo/run/";
  // v1.5.1 releases a still on change but leaves the last blob URL
  // registered on destroy. Revoke it on close and failed photo setup too.
  if (path === "pocket-avatar.js") {
    text = text.replace(
      "this.root.replaceChildren()}sound(){",
      "this.still.src.startsWith(`blob:`)&&URL.revokeObjectURL(this.still.src),this.root.replaceChildren()}sound(){",
    );
  }
  if (path === "assets/ears-BtlQSu0E.js") {
    text = text.replaceAll(".gz`", ".gz.bin`");
  }
  const replacements = [
    [cdn + "pyodide/v0.29.0/full/", run],
    [cdn + "pyodide/v${U}/full/", run],
    [cdn + "npm/@mediapipe/tasks-vision@1.2.3/wasm/", run],
    [cdn + "npm/onnxruntime-web@1.31.1/dist/", run],
    [cdn + "npm/onnxruntime-web@${eg.versions.web}/dist/", run],
    [hub + "darlow/pocket-avatar/resolve/main/", base],
    [sources.face[0], base + "makers/face/"],
    [sources.ears[0], base + "makers/ears/"],
    [
      hub +
        "maxime/pocket-tts-18m-onnx/resolve/9b874ef8e0be4a95a352a0fe0455e064e75404e0/english_18m_refl_2026-10/",
      base + "makers/voice/",
    ],
    [
      hub + "${e}/resolve/${t}/${n}",
      base + "makers/brain/${e.split('/')[1]}/${n}",
    ],
    [hub, base + "makers/brain/"],
    ["https://brain.local/${e}?${t}", base + "cache/${e}?${t}"],
  ];
  for (const [from, to] of replacements) {
    text = text.replaceAll("`" + from + "`", "`" + to + "`");
  }
  // The loader preallocates a fixed-length byte array for Pyodide.
  text = text.replaceAll(
    "[`pyodide.mjs`,17616]",
    "[`pyodide.mjs`," + pyodideSize + "]",
  );
  return (
    "// Modified by Companion Intelligence. Local runtime and model defaults only.\n" +
    text
  );
}

async function verified(file, entry) {
  try {
    if ((await stat(file)).size !== entry.size) return false;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex") === entry.digest;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

// Keep partial and unverified scripts outside public/. Publish each complete
// file by atomic rename. An interrupted install can reuse all verified files.
async function download(entry, temp) {
  const response = await fetch(entry.url, {
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok || !response.body) throw Error(`HTTP ${response.status}`);
  let bytes = 0;
  await pipeline(
    response.body,
    async function* limit(chunks) {
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (bytes > entry.size) throw Error("Larger than the pinned file");
        yield chunk;
      }
    },
    createWriteStream(temp, { flags: "wx" }),
  );
  if (!(await verified(temp, entry))) throw Error("Size or SHA-256 mismatch");
}

async function stage() {
  const entries = manifest.filter(({ group }) => group !== "vision" || vision);
  const mb = (entries.reduce((n, e) => n + e.size, 0) / 1e6).toFixed(1);
  console.log(
    `Pocket Avatar · ${entries.length} files · ${mb} MB · ${check ? "offline check" : "install"}`,
  );
  const scratch = join(root, ".tmp");
  if (!check) await mkdir(scratch, { recursive: true });
  const staging = check ? undefined : await mkdtemp(join(scratch, "pocket-"));
  let next = 0;
  let downloaded = 0;
  const failures = [];
  async function worker() {
    while (next < entries.length) {
      const index = next++;
      const entry = entries[index];
      const target = join(output, entry.path);
      try {
        const local = localCopies.get(entry.path);
        if (await verified(target, local ?? entry)) continue;
        if (check) throw Error("Missing or mismatched");
        const temp = join(staging, String(index));
        const reuse = local && (await verified(target, entry));
        if (!reuse) {
          for (let attempt = 0; ; attempt++) {
            try {
              await download(entry, temp);
              break;
            } catch (error) {
              await rm(temp, { force: true });
              if (attempt === 3) throw error;
              await new Promise(resolve => setTimeout(resolve, 1500 * 2 ** attempt));
            }
          }
          downloaded++;
        }
        if (local) {
          const text = await readFile(reuse ? target : temp, "utf8");
          await writeFile(temp, localize(entry.path, text));
          if (!(await verified(temp, local)))
            throw Error("Local copy hash mismatch");
        }
        await mkdir(dirname(target), { recursive: true });
        await rename(temp, target);
      } catch (error) {
        failures.push(
          `${entry.path}: ${error.cause?.message ?? error.message}`,
        );
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: 4 }, worker));
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
  }
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  } else {
    console.log(
      `Verified ${entries.length} files (${downloaded} downloaded) in ${output}`,
    );
  }
}

await stage();
