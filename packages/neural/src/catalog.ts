import type { Plugin } from './types.ts'

/**
 * Every neural avatar this project has tried or wants to try. To add one, append an entry here. To make it run, add
 * a front end in apps/web/src/neural/frontEnds.tsx or a driver in scripts/neural-host/drivers.mjs.
 *
 * `measured` holds our own runs only, docs/NEURAL-PLUGINS.md says where each came from. `memoryMB`
 * is the measured peak with room for a desktop, or the maker's figure where the note says so.
 */
export const CATALOG: readonly Plugin[] = [
  {
    id: 'gaussian',
    name: 'Gaussian head',
    role: 'live',
    source: 'https://github.com/NavodPeiris/gsplat-talkinghead',
    commercial: 'check',
    licence: 'MIT code. The heads come from LAM, whose weights have separate terms.',
    builds: [
      {
        id: 'gaussian-webgl2',
        name: 'WebGL 2',
        runs: 'browser',
        needs: { webgl2: true },
        downloadMB: 2,
        measured: [],
        support: 'app',
        quality: 10
      }
    ]
  },
  {
    id: 'pocket',
    name: 'Pocket Avatar',
    role: 'live',
    source: 'https://github.com/kerpopule/pocket-avatar',
    commercial: 'yes',
    licence: 'Apache 2.0 code and CC BY 4.0 model. Keep the visible credit to Steve Darlow.',
    builds: [
      {
        id: 'pocket-webgpu',
        name: 'WebGPU',
        runs: 'browser',
        needs: { webgpu: true, shaderF16: true },
        downloadMB: 100,
        measured: [],
        support: 'app',
        quality: 20,
        note: 'A first custom photo downloads 135 MB more.'
      }
    ]
  },
  {
    id: 'flashhead',
    name: 'SoulX-FlashHead Lite',
    role: 'live',
    source: 'https://github.com/Soul-AILab/SoulX-FlashHead',
    commercial: 'check',
    licence: 'Apache 2.0 transformer. Its LTX video decoder has Open RAIL-M use limits.',
    builds: [
      {
        id: 'flashhead-cuda-512',
        name: 'NVIDIA, 512 px',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda', memoryMB: 6500 },
        downloadMB: 7900,
        measured: [
          { device: 'RTX 4080 Laptop', keepsUp: true, result: 'Made 26 to 34 pictures a second. Speech needs 25.' }
        ],
        support: 'host',
        quality: 40
      },
      {
        id: 'flashhead-rdna3-384',
        name: 'AMD Navi 31, 384 px',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'rocm', chip: 'gfx1100', memoryMB: 9000 },
        downloadMB: 7900,
        measured: [
          { device: 'RX 7900 XTX', keepsUp: true, result: '40 to 41 pictures a second per card on two simultaneous workers at 384 px, 16 frames per block.' }
        ],
        support: 'host',
        quality: 36
      },
      {
        id: 'flashhead-rocm-384',
        name: 'AMD, 384 px',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'rocm', chip: 'gfx1151', memoryMB: 6000 },
        downloadMB: 7900,
        measured: [
          { device: 'Radeon 8060S', keepsUp: true, result: 'Made 24 to 30 pictures a second. Speech needs 25.' }
        ],
        support: 'host',
        quality: 36
      },
      {
        id: 'flashhead-rocm-512',
        name: 'AMD, 512 px',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'rocm', chip: 'gfx1151', memoryMB: 7000 },
        downloadMB: 7900,
        measured: [
          { device: 'Radeon 8060S', keepsUp: false, result: 'Made 13 to 17 pictures a second. Speech needs 25.' }
        ],
        support: 'host',
        quality: 35
      }
    ]
  },
  {
    id: 'ditto',
    name: 'Ditto',
    role: 'live',
    source: 'https://github.com/antgroup/ditto-talkinghead',
    commercial: 'no',
    licence: 'Apache 2.0 code. The InsightFace detector it ships with is for noncommercial research.',
    builds: [
      {
        id: 'ditto-cuda',
        name: 'NVIDIA, PyTorch',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda', memoryMB: 5500 },
        downloadMB: 2200,
        measured: [
          { device: 'RTX 4080 Laptop', keepsUp: false, result: 'Made 14 to 17 pictures a second. Speech needs 25.' }
        ],
        support: 'host',
        quality: 25
      },
      {
        id: 'ditto-tensorrt',
        name: 'NVIDIA, TensorRT',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda' },
        measured: [],
        support: 'none',
        quality: 30,
        note: 'The maker’s fast path.'
      },
      {
        id: 'ditto-coreml',
        name: 'Mac, Core ML',
        runs: 'host',
        needs: { os: ['mac'], accelerator: 'metal' },
        measured: [],
        support: 'none',
        quality: 30,
        note: 'The Ampixa port claims about 25 pictures a second.'
      }
    ]
  },
  {
    id: 'joi',
    name: 'Joi C1-Avatar Turbo',
    role: 'live',
    source: 'https://huggingface.co/tencent/Joi-C1-Avatar',
    commercial: 'check',
    licence:
      'MiniMax H3 Community License for the model, which excludes the US, the EU, the UK and South Korea. Apache 2.0 code.',
    builds: [
      {
        id: 'joi-cuda',
        name: 'NVIDIA, 540 px',
        runs: 'host',
        // A 16 GB card reports a little less than 16,384.
        needs: { os: ['linux'], accelerator: 'cuda', memoryMB: 16000 },
        downloadMB: 10500,
        measured: [],
        support: 'none',
        quality: 45,
        note:
          'Its makers claim 29 pictures a second on an RTX 4090 with 24 GB or an RTX 50 card with 16 GB. It also downloads parts of MiniMax H3 and Qwen3-VL 32B. Its licence doesn’t cover the US, the EU, the UK or South Korea.'
      }
    ]
  },
  {
    id: 'musetalk',
    name: 'MuseTalk',
    role: 'live',
    source: 'https://github.com/TMElyralab/MuseTalk',
    commercial: 'check',
    licence: 'MIT code. Ask about the HDTF training data behind the weights.',
    builds: [
      {
        id: 'musetalk-cuda',
        name: 'NVIDIA',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda' },
        downloadMB: 9000,
        measured: [],
        support: 'none',
        quality: 15,
        note: 'Packaged for the Marketplace as AI Avatar System.'
      }
    ]
  },
  {
    id: 'sparklive',
    name: 'SparkLive',
    role: 'live',
    source: 'https://github.com/Enntity/sparklive',
    commercial: 'check',
    licence: 'Mixed. Includes FlashHead Lite and its terms.',
    builds: [
      {
        id: 'sparklive-cuda',
        name: 'NVIDIA DGX Spark',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda' },
        measured: [],
        support: 'none',
        quality: 15,
        note: 'Only its transport was tested here. FlashHead Lite is the same portrait model.'
      }
    ]
  },
  {
    id: 'wav2arkit',
    name: 'Wav2ARKit',
    role: 'motion',
    source: 'https://huggingface.co/myned-ai/wav2arkit_cpu',
    commercial: 'yes',
    licence: 'Apache 2.0',
    builds: [
      {
        id: 'wav2arkit-cpu',
        name: 'Processor',
        runs: 'host',
        needs: { os: ['linux', 'mac'], memoryMB: 2000, cores: 4 },
        downloadMB: 404,
        measured: [
          { device: 'Apple M2 Max', keepsUp: true, result: 'Made 200 ms of motion in 51 ms or less, 95 times in 100.' }
        ],
        support: 'host',
        quality: 20
      }
    ]
  },
  {
    id: 'lam',
    name: 'LAM',
    role: 'builder',
    source: 'https://github.com/aigc3d/LAM',
    commercial: 'check',
    licence: 'CC BY 4.0 weights. Where its FLAME face rig came from is unresolved.',
    builds: [
      {
        id: 'lam-coreml',
        name: 'Mac, Core ML',
        runs: 'host',
        needs: { os: ['mac'], accelerator: 'metal', memoryMB: 4000 },
        downloadMB: 638,
        measured: [{ device: 'Apple M2 Max', keepsUp: true, result: 'Built a head in 18 to 28 seconds.' }],
        support: 'manual',
        quality: 20,
        note: 'Its memory figure is an estimate.'
      }
    ]
  },
  {
    id: 'longcat',
    name: 'LongCat Avatar 1.6',
    role: 'clip',
    source: 'https://huggingface.co/fedeinfe/LongCat-Video-Avatar-1.6-MLX-bf16',
    commercial: 'yes',
    licence: 'MIT code and weights',
    builds: [
      {
        id: 'longcat-mlx',
        name: 'Mac, MLX',
        runs: 'host',
        needs: { os: ['mac'], accelerator: 'metal', memoryMB: 40000 },
        downloadMB: 48000,
        measured: [
          { device: 'Apple M2 Max', keepsUp: true, result: 'One second of video took 66 to 195 seconds.' }
        ],
        support: 'manual',
        quality: 40
      }
    ]
  },
  {
    id: 'echomimic',
    name: 'EchoMimicV2',
    role: 'clip',
    source: 'https://github.com/antgroup/echomimic_v2',
    commercial: 'check',
    licence: 'Apache 2.0 code. Read the terms of each model it downloads.',
    builds: [
      {
        id: 'echomimic-cuda',
        name: 'NVIDIA',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda', memoryMB: 16000 },
        measured: [],
        support: 'none',
        quality: 20,
        note: 'Packaged for the Marketplace. The memory figure is the maker’s.'
      }
    ]
  },
  {
    id: 'duix',
    name: 'Duix Avatar',
    role: 'clip',
    source: 'https://github.com/duixcom/Duix-Avatar',
    commercial: 'check',
    licence: 'DUIX.COM Community License',
    builds: [
      {
        id: 'duix-cuda',
        name: 'NVIDIA',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda' },
        measured: [],
        support: 'none',
        quality: 20,
        note: 'The Hub install failed, and its service has no sign-in. Keep it off shared networks.'
      }
    ]
  },
  {
    id: 'magihuman',
    name: 'MagiHuman',
    role: 'clip',
    source: 'https://github.com/GAIR-NLP/daVinci-MagiHuman',
    commercial: 'check',
    licence: 'Not reviewed here.',
    builds: [
      {
        id: 'magihuman-cuda',
        name: 'NVIDIA',
        runs: 'host',
        needs: { os: ['linux'], accelerator: 'cuda' },
        measured: [],
        support: 'none',
        quality: 20,
        note: 'Only its code was tried here, never the model.'
      }
    ]
  }
]
