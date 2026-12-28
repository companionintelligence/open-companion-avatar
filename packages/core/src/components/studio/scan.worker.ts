import { smoothProfile } from './scanSmooth'
import { finishMaps } from './scanFinish'
import { strandGroom, type HairGroom, restoreHair } from './scanHair'
import { calibrate, carve, validateLimbs, type Frame } from './scanSurface'
import { matte, stereo } from './scanStereo'
import { fitContours } from './scanContour'
import { refineHands, type HandSample } from './scanHands'
import { paint, fillFingerGaps } from './scanTexture'
import { refineFace, subdivideHead } from './scanFace'
import type { ExpressionFrame } from './scanExpression'

export type ScanInput = {
  hands: HandSample[]
  frames: Frame[]
  distance: number
}
export type ScanOutput = ReturnType<typeof paint> & {
  finish: ReturnType<typeof finishMaps>
  faceViews: number
  expression?: ExpressionFrame
  hair?: HairGroom
  locks: number
  detailViews: number
  hands: number[][][]
  joints: number[][]
  facialDepth: boolean
  matches: number
}

self.onmessage = ({ data }: MessageEvent<ScanInput>) => {
  try {
    data.frames.forEach(matte)
    data.frames.forEach(restoreHair)
    const { cameras, joints } = calibrate(data.frames, data.distance)
    for (const { side, frame, points } of data.hands) {
      const observed = data.frames[frame].pose[15 + side]
      const fixed = cameras[frame].pose[15 + side]
      for (const p of points) {
        p[0] += fixed.x - observed.x
        p[1] += fixed.y - observed.y
      }
    }
    const surface = carve(cameras)
    validateLimbs(surface, cameras[0])

    self.postMessage({ status: 'Matching surface detail across views…' })
    const matches = stereo(surface, cameras)
    fitContours(surface, cameras)
    const hands = refineHands(surface, cameras, joints, data.hands)
    if (cameras[0].face) subdivideHead(surface)
    const faceViews = refineFace(surface, cameras)
    smoothProfile(surface)
    if (data.frames[0].portrait?.closeup && !faceViews)
      throw new Error('The face close-up did not match the front of the scan. Check the first angle and try again.')
    self.postMessage({ status: 'Projecting the visible surfaces…' })
    const result = paint(surface, cameras)
    const handFinish = fillFingerGaps(result, hands, cameras, data.hands)
    self.postMessage({ status: 'Tracing hair strands…' })
    const hair = strandGroom(result, cameras)
    self.postMessage({ status: 'Fitting surface detail and highlights…' })
    const finish = finishMaps(result, cameras, handFinish)
    const locks = hair?.count ?? 0
    const detailViews = cameras.filter((c) => c.details).length
    const { positions, normals, uv, indices, pixels } = result
    // Ground only after projection so all cameras still address source pixels.
    let ground = Infinity
    for (let i = 1; i < positions.length; i += 3) ground = Math.min(ground, positions[i])
    for (let i = 1; i < positions.length; i += 3) positions[i] -= ground
    if (hair) for (let i = 1; i < hair.positions.length; i += 3) hair.positions[i] -= ground
    for (const joint of joints) joint[1] -= ground
    for (const hand of hands) for (const p of hand) p[1] -= ground
    const { face, cx, cy, scale, verticalScale, distance } = cameras[0]
    const expression = faceViews && face ? { face, cx, cy, scale, verticalScale, distance, ground } : undefined
    self.postMessage(
      {
        ...result,
        finish,
        locks,
        hair,
        detailViews,
        hands,
        joints,
        faceViews,
        expression,
        facialDepth: faceViews > 0,
        matches
      },
      {
        transfer: [
          result.splat.buffer,
          result.fingerTags.buffer,
          positions.buffer,
          normals.buffer,
          uv.buffer,
          indices.buffer,
          pixels.buffer,
          finish.normal.buffer,
          finish.roughness.buffer,
          ...(hair
            ? [hair.positions.buffer, hair.normals.buffer, hair.colors.buffer, hair.uv.buffer, hair.indices.buffer]
            : [])
        ]
      }
    )
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Could not reconstruct this turn.'
    })
  }
}
