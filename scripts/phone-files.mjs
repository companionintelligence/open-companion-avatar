/**
 * Which files the phone apps leave on the website and download on first use (packages/core/src/services/downloads).
 * Only data belongs here. The app stores do not allow an app to download programs, WebAssembly included.
 */
export const origin = 'https://opencompanion.org'

export const groups = {
  avatar: { label: 'this avatar' },
  voice: { label: 'the voices of the live cast', together: true, recurring: true },
  motion: { label: 'the motion model', together: true },
  tracking: { label: 'the camera tracking model' }
}

/**
 * The avatars that stay: the hosts and guests of every room in the app, the usual stand-in, and the bodies of the four
 * drawn portraits. They keep the built-in rooms whole without a connection. An island does without its two people when
 * they cannot be had (Diorama.tsx), so those are downloaded. keptAvatars.node.test.ts compares this with the rooms.
 */
export const keptAvatars = [
  'avatars/25-1-3_CI_model_male_Greg.hd.glb',
  ...[
    'Female_Adult_01.hd', 'Female_Adult_02.hd', 'Female_Adult_04.hd', 'Female_Adult_07.hd',
    'Male_Adult_01.hd', 'Male_Adult_04.hd', 'Male_Adult_05.hd', 'Male_Adult_07.hd', 'Male_Adult_07.navy-02',
    'Male_Adult_09.hd', 'Male_Adult_13.hd', 'Male_Adult_13.blue-01',
    'Female_Adult_06.low', 'Female_Adult_12.low',
    'Female_Adult_15.low', 'Male_Adult_06.low', 'Male_Adult_11.low', 'Male_Adult_12.low', 'Male_Adult_14.low', 'Business_Female_01.low', 'Business_Female_02.low',
    'Business_Female_03.low', 'Business_Female_04.low', 'Business_Male_04.low', 'Business_Male_05.low',
    'Business_Male_07.low', 'Construction_Female_01.low', 'Construction_Male_03.low',
    'Gardener_Male_01.low', 'Medical_Female_03.low', 'Medical_Male_01.low',
    'Pilot_Female_02.low'
  ].map((name) => `avatars/rocketbox/${name}.glb`)
]

const tracking = ['face_landmarker.task', 'hand_landmarker.task', 'pose_landmarker_lite.task', 'hair_segmenter.tflite']

/** The group a file of the build is downloaded in, or undefined for one that stays. `path` starts with `assets/`. */
export function downloadGroup(path) {
  const file = path.replace(/^assets\//, '')
  if (/^avatars\/.*\.(glb|vrm)$/.test(file)) return keptAvatars.includes(file) ? undefined : 'avatar'
  if (/^cast-[^/]+\/part-\d+\.bin$/.test(file)) return 'voice'
  if (/^studio-v1\/motion-\d\.bin$/.test(file)) return 'motion'
  if (tracking.some((name) => file === 'studio-v1/' + name)) return 'tracking'
}
