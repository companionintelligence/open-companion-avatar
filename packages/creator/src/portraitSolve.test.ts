import { describe, it, expect } from 'vitest'
import { anchors, deformFace, displacedAnchors } from './faceShape'
import { neutralPoints, portraitPoints } from './realBody'
import { people } from './recipes'
import { fitFace, reprojection, type Observation } from './portraitSolve'
import { Vector3 } from 'three'

const base = portraitPoints(people[3].recipe)
const d = anchors(base).flatMap(({ x, y }) => {
  const dy = y - base[13606 * 3 + 1]
  return [
    Math.round(x * 4800),
    Math.round(460 * Math.cos(dy * 57)),
    Math.round(660 * Math.exp(-(x * x + (dy + 0.021) ** 2) / 0.00063)),
  ]
})
const target = deformFace(base.slice(), d)
function photo(angle: number, face = target): Observation {
  const pts = anchors(face),
    a = (angle * Math.PI) / 180
  const camera = new Vector3(Math.sin(a), 0, Math.cos(a))
  const side = new Vector3(Math.cos(a), 0, -Math.sin(a))
  return {
    width: 960,
    height: 960,
    landmarks: pts.map((v) => {
      const q = v.clone().sub(pts[168])
      const s = 3.75 / (1 - 0.78 * q.dot(camera))
      return { x: 0.5 + q.dot(side) * s, y: 0.37 - q.y * s }
    }),
  }
}
describe('multi-photo shared facial shape', () => {
  it('matches the full animation mesh at every observation during refinement', () => {
    expect(displacedAnchors(base, d)).toEqual(anchors(target))
    expect(base).toEqual(portraitPoints(people[3].recipe))
  })
  it('recovers proportions at unseen angles without baking the result into the preset', () => {
    const r = structuredClone(people[3].recipe)
    const different = neutralPoints(r, {
      eyeSize: -55,
      eyeTilt: 38,
      mouth: -65,
      lipSize: 32,
      noseSize: 50,
      jaw: 40,
      bridge: -38,
    })
    const views = [-38, 0, 40].map((angle) => photo(angle, different))
    const rigid = deformFace(base.slice(), fitFace(base, views).offsets)
    const fit = fitFace(r, views)
    const reversed = fitFace(r, views.slice().reverse())
    expect(fit.proportions).toEqual(reversed.proportions)
    expect(fit.offsets).toEqual(reversed.offsets)
    expect(fit.proportions!.eyeSize).toBeLessThan(-20)
    expect(fit.proportions!.mouth).toBeLessThan(-20)
    expect(r).toEqual(people[3].recipe)
    r.portrait!.identity = {
      version: 2,
      views: 3,
      offsets: fit.offsets,
      proportions: fit.proportions!,
      skin: { tone: [110, 100, 90], patch: '' },
    }
    const fitted = portraitPoints(JSON.parse(JSON.stringify(r)))
    for (const a of [-19, 25]) {
      const holdout = photo(a, different)
      expect(reprojection(fitted, holdout).allMedian).toBeLessThan(
        reprojection(rigid, holdout).allMedian * 0.8,
      )
    }
    delete r.portrait!.identity
    expect(portraitPoints(r)).toEqual(base)
  })
  it('reduces projection error at a held-out angle and leaves the neck and rest skeleton intact', () => {
    const images = [photo(-42), photo(0), photo(38)]
    const fit = fitFace(base, images)
    expect(fit.projections).toHaveLength(3)
    const result = deformFace(base.slice(), fit.offsets)
    const withheld = photo(23)
    expect(reprojection(result, withheld).points).toBe(468)
    expect(reprojection(result, withheld).allP95).toBeLessThan(reprojection(base, withheld).allP95)
    expect(reprojection(result, withheld).percent).toBeLessThan(
      reprojection(base, withheld).percent * 0.76,
    )
    for (let i = 0; i < base.length; i += 3)
      if (
        base[i + 1] < base[13606 * 3 + 1] - 0.14 &&
        (base[i] !== result[i] || base[i + 1] !== result[i + 1] || base[i + 2] !== result[i + 2])
      )
        throw Error('body changed')
    for (const [upper, lower] of [
      [6785, 6828],
      [1, 44],
      [474, 493],
    ]) {
      const gap = (p: Float32Array) => p[3 * upper + 1] - p[3 * lower + 1]
      expect(Math.abs(gap(base) - gap(result))).toBeLessThan(0.0014)
    }
  })
  it('ignores masked points in both the fit and the residual and rejects a bad first view independently of order', () => {
    const a = photo(3),
      b = photo(-35),
      c = photo(40)
    const bad = { ...a, landmarks: a.landmarks.map((p, i) => ({ ...p, x: i % 2 ? 0.2 : 0.8 })) }
    const fit = fitFace(base, [bad, a, b, c])
    const other = fitFace(base, [c, b, a, bad])
    expect(fit.reports[0].reason).not.toBe('')
    expect(fit.projections).toHaveLength(3)
    expect(fit.offsets).toEqual(other.offsets)
    const mask = a.landmarks.map((_, i) => (i % 7 ? 1 : 0))
    const x = fitFace(base, [{ ...a, weights: mask }, b, c])
    const y = fitFace(base, [
      {
        ...a,
        weights: mask,
        landmarks: a.landmarks.map((p, i) => (mask[i] ? p : { x: 20, y: 50 })),
      },
      b,
      c,
    ])
    expect(x.offsets).toEqual(y.offsets)
    expect(x.reports).toEqual(y.reports)
  })
  it('refuses side-only sets, tiny faces and near-duplicate cameras as independent evidence', () => {
    expect(() => fitFace(base, [photo(-48), photo(45)])).toThrow(/front/)
    expect(() => fitFace(base, [{ ...photo(0), width: 80, height: 80 }])).toThrow()
    expect(fitFace(base, [photo(0), photo(1), photo(47)]).projections).toHaveLength(2)
  })
})
