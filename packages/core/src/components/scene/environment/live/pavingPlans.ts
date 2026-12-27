import type { JourneyId } from '../environmentTypes'
import { stalls, surveys } from './places'
import { tau } from '../dioramas/kit'

// Plan coordinates are metres on the same survey as the walkers. Draw once
// per visit, never on animation frames. No dependence on downloaded fonts.
type Site = JourneyId
type XY = [number, number]
const chalk = '#eae2c9'
const amber = '#e6aa44'
const pitch = '#20212a'
const rose = '#bf4536'

export function paintPlan(ctx: CanvasRenderingContext2D, id: Site) {
  const { summit, counter, side, bend } = surveys[id]
  // Keep the wear field repeatable without advancing the landscape's RNG.
  let seed = Math.floor((bend + 3) * 9763)
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  function rect(x: number, z: number, w: number, h: number, c: string) {
    ctx.fillStyle = c
    ctx.fillRect(x, z, w, h)
  }
  function fill(c: string) {
    rect(-16, -20, 32, 33, c)
  }
  function line(c: string, width: number, ...points: XY[]) {
    ctx.beginPath()
    ctx.moveTo(...points[0])
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i])
    ctx.strokeStyle = c
    ctx.lineWidth = width
    ctx.stroke()
  }
  function ring(x: number, z: number, r: number, w: number, c: string) {
    ctx.beginPath()
    ctx.arc(x, z, r, 0, tau)
    ctx.strokeStyle = c
    ctx.lineWidth = w
    ctx.stroke()
  }
  function label(x: number, z: number, size: number, s: string, c = chalk) {
    ctx.fillStyle = c
    ctx.font = 'bold ' + size * 100 + 'px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.save()
    ctx.translate(x, z)
    ctx.scale(0.01, 0.01)
    ctx.fillText(s, 0, 0)
    ctx.restore()
  }
  function patch(x: number, z: number, r: number, c: string) {
    const stain = ctx.createRadialGradient(x, z, 0, x, z, r)
    stain.addColorStop(0, c)
    stain.addColorStop(1, c.slice(0, 7) + '00')
    ctx.fillStyle = stain
    ctx.fillRect(x - r, z - r, 2 * r, 2 * r)
  }
  // Courses, expansion joints and a thin chipped lip on the light side.
  function lay(w: number, d: number, palette: string[], joint: number, offset = 0) {
    fill('#453e38')
    for (let row = 0, z = -20; z < 13; row++, z += d) {
      const shift = ((row * offset) % 1) * w
      for (let x = -16 - shift; x < 16; x += w) {
        rect(x, z, w - joint, d - joint, palette[Math.floor(rand() * palette.length)])
        rect(x, z, w - joint, 0.021, '#fff7e338')
        rect(x, z, 0.022, d - joint, '#14122339')
      }
    }
  }
  function drain(x: number, z: number, w: number, d: number) {
    rect(x - 0.035, z - 0.035, w + 0.07, d + 0.07, '#827868')
    rect(x, z, w, d, '#231f21')
    for (let i = 0.04; i < Math.max(w, d); i += 0.115)
      if (d > w) rect(x, z + i, w, 0.05, '#575652')
      else rect(x + i, z, 0.05, d, '#575652')
  }
  function dials(x: number, z: number, r: number, n: number, c: string) {
    ctx.save()
    ctx.translate(x, z)
    for (let i = 0; i < n; i++) {
      rect(-0.023, r, 0.046, i % 5 === 0 ? 0.34 : 0.13, c)
      ctx.rotate(tau / n)
    }
    ctx.restore()
  }
  function footprints(count: number, start: XY, end: XY, tint: string) {
    for (let i = 0; i < count; i++) {
      const t = i / count
      const x = start[0] * (1 - t) + end[0] * t + 0.12 * Math.sin(t * 9) + 0.21 * (i % 2)
      const z = start[1] * (1 - t) + end[1] * t
      ctx.save()
      ctx.translate(x, z)
      ctx.rotate(Math.atan2(end[0] - start[0], start[1] - end[1]) + rand() * 0.28 - 0.14)
      rect(-0.06, -0.15, 0.12, 0.16, tint)
      rect(-0.05, 0.06, 0.1, 0.09, tint)
      for (let j = 0; j < 4; j++) rect(-0.05, -0.12 + 0.03 * j, 0.1, 0.014, '#eeeae143')
      ctx.restore()
    }
  }
  ctx.save()
  ctx.scale(ctx.canvas.width / 31, ctx.canvas.height / 32)
  ctx.translate(15.5, 19.5)
  switch (id) {
    case 'old-gate':
      lay(1.34, 0.7, ['#b6a287', '#bfa990', '#b19b7d', '#c1b39a'], 0.023, 0.5)
      for (const r of [1.65, 1.72, 2.5]) ring(summit, -13, r, 0.034, '#5b382c91')
      dials(summit, -13, 1.82, 40, '#a37238')
      for (let i = 0; i < 80; i++) patch(rand() * 29 - 14.5, rand() * 31 - 19, 0.9, '#64504545')
      break
    case 'northern-lights':
      fill('#c4d5df')
      for (let i = 0; i < 450; i++) patch(rand() * 32 - 16, rand() * 33 - 20, 1 + rand(), '#7792b227')
      for (const s of [-1, 1])
        line('#637da34d', 0.08, [-6 + s * 0.4, 12.5], [-4 + s * 0.4, 4], [summit + s * 0.4, -13])
      footprints(27, [counter, -3], [summit, -11], '#56789062')
      break
    case 'star-deck':
      lay(2.37, 1.16, ['#7a8e98', '#8897a3', '#8d9fa3'], 0.024)
      for (const s of [-1, 1]) {
        drain(8.53 * s, -19.5, 0.33, 32)
        line('#89cfb2', 0.065, [7.93 * s, 12.5], [7.93 * s, -19.5])
        for (let z = -16; z < 11; z += 4) rect(8.07 * s, z, 0.13, 1, '#dae2e0')
      }
      label(counter, -2.17, 0.34, 'NURSERY   /   A', pitch)
      break
    case 'concert-stage':
      lay(3.4, 0.23, ['#a17e66', '#9f755b', '#b08569', '#96705d'], 0.012, 0.38)
      for (const side of [-1, 1]) {
        for (let z = -17; z < 10; z += 1.6) {
          rect(side * 6, z, 0.29, 0.046, amber)
          rect(side * 6 + 0.13, z - 0.09, 0.046, 0.23, amber)
        }
        line('#211b20', 0.09, [counter, -4], [side * 11, -4], [side * 11, -19])
      }
      break
    case 'kitchen': {
      // Terracotta market court with inlaid stall pitches and wet channels.
      lay(0.52, 0.52, ['#b9704b', '#a86141', '#ad6749', '#c28058', '#995435'], 0.019)
      for (const [x, z] of stalls(id)) {
        for (const d of [-1, 1]) rect(x + d * 1.78, z - 0.84, 0.12, 2.58, '#e7bd83')
        for (let i = 0; i < 14; i++) rect(x - 1.75 + i * 0.25, z + 1.74, 0.244, 0.18, i % 2 ? '#d99757' : '#315957')
        for (let i = 0; i < 11; i++) patch(x + rand() * 3 - 1.5, z + 0.7 + rand() * 1.25, 0.62, '#381c117c')
      }
      for (const x of [-2, 6]) drain(x, -18, 0.29, 29)
      break
    }
    case 'workshop': {
      // Sweep of a lacquered cycling track. Lane lines follow the banking.
      fill('#c78e55')
      const x = 23,
        z = -8
      for (let i = 0; i < 150; i++) ring(x, z, 4 + i * 0.26, 0.245, i % 3 ? '#b17e4a' : '#d99859')
      ring(x, z, 19.4, 1.17, '#427b92')
      for (const [n, c] of [pitch, rose, '#184da8'].entries()) ring(x, z, [20.3, 21.05, 24][n], 0.087, c)
      for (let i = 0; i < 24; i++) ring(x, z, 20 + 7 * rand(), 0.025, '#351c1844')
      rect(-6, 1, 13, 0.64, chalk)
      rect(-6, 1.29, 13, 0.065, pitch)
      label(3.7, 2.35, 1.13, '02', pitch)
      label(-2.4, 2.35, 1.13, '01', pitch)
      break
    }
    case 'observatory': {
      // Brass azimuth scale set into the slate apron above the lake.
      lay(1.35, 0.9, ['#384a56', '#415867', '#4b616a', '#4a535b'], 0.021, 0.5)
      ring(0, 3.3, 4.6, 0.11, '#997147')
      ring(0, 3.3, 5.17, 0.046, '#7f6441')
      dials(0, 3.3, 4.69, 180, '#d9b36c')
      for (const [x, z, c] of [
        [0, -2.6, 'N'],
        [5.9, 3.3, 'E'],
        [-5.9, 3.3, 'W'],
        [0, 9.2, 'S']
      ] as const)
        label(x, z, 0.68, c, '#e4c489')
      for (const x of [-0.14, 0.14]) rect(x, -18, 0.027, 29, '#c39c60')
      for (let i = 0; i < 340; i++) patch(rand() * 31 - 15.5, -20 + rand() * 32, 0.9, '#b6c8df25')
      break
    }
    case 'record-shop': {
      // Pier deck, salt-bleached splice plates, taped cable runs.
      lay(3.8, 0.29, ['#77523f', '#85604b', '#64483b', '#876853', '#724535'], 0.018, 0.37)
      for (let x = -12; x < 16; x += 5.7) {
        rect(x, -20, 0.24, 33, '#4b4a48')
        for (let z = -19; z < 13; z += 0.52) ring(x + 0.12, z, 0.042, 0.045, '#929192')
      }
      for (let i = 0; i < 3; i++) {
        line(
          i === 0 ? '#792e27' : '#191926',
          0.045,
          [counter + i * 0.07, -4],
          [-3.3 + i * 0.08, 3.8],
          [-1.8, 4 + i * 0.07],
          [3.2, 4 + i * 0.07],
          [5 + i * 0.09, -2]
        )
      }
      for (const x of [-3, 1.6, 3.1]) rect(x, 3.85, 0.17, 0.54, '#acaaa0')
      for (const x of [-2.1, 2.1]) {
        ring(x, -1, 1.04, 0.048, '#dbab53')
        label(x, -1, 0.42, 'MIC ' + (x < 0 ? 'A' : 'B'))
      }
      break
    }
    case 'retrofutura': {
      // A snow-blown apron. The stand number matches the control room.
      lay(4.7, 4.7, ['#4d5963', '#576165', '#5c666b'], 0.05)
      for (const s of [-1, 1]) {
        rect(5.5 * s, -19, 0.17, 31, chalk)
        for (let z = -19; z < 13; z += 1.3) rect(5.2 * s, z, 0.12, 0.83, rose)
        for (let i = 0; i < 145; i++) patch(s * (6 + rand() * 10), rand() * 32 - 20, 1 + rand(), '#c1cdde8a')
      }
      rect(-0.08, -19, 0.16, 31, amber)
      rect(-1.6, 1, 3.2, 2.2, '#2f3339')
      label(0, 2, 1.98, '07', amber)
      for (let i = 0; i < 6; i++) {
        rect(-4 + i * 1.47, -8, 0.68, 2.8, chalk)
        for (const s of [-1, 1]) rect(s * 2.14 + rand() * 0.5, -16, 0.19, 24, '#1e142339')
      }
      break
    }
    case 'datacenter-1970s': {
      // Loading dock, ribbed shutters and wheel stops.
      lay(2.5, 5, ['#807c78', '#73716a', '#858884', '#777975'], 0.024)
      for (let i = -2; i <= 2; i++) {
        const x = i * 6
        for (const s of [-1, 1]) {
          rect(x + s * 2.16, -18, 0.11, 15, '#abae84')
          for (let j = 0; j < 5; j++) patch(x + s * (1.25 + rand() * 0.25), rand() * 8 - 11, 0.75, '#17182675')
        }
        label(x, -3.84, 0.99, 'B' + (3 + i), '#e4d8ac')
        drain(x - 1.46, -1, 2.9, 0.36)
      }
      for (let i = -15; i < 16; i += 0.64) line(amber, 0.27, [i, 1], [i + 0.9, 2.05])
      break
    }
    case 'museum-1960s': {
      // Limestone arcade, dark river-marble borders and compass mosaic.
      lay(1.4, 0.71, ['#c5bbaa', '#cfc2ab', '#bbad97', '#c4b398'], 0.023, 0.5)
      for (let i = -2; i <= 2; i++) {
        rect(i * 6 - 2.22, -19, 0.31, 31, '#496155')
        rect(-16, i * 6 - 3, 32, 0.31, '#496155')
      }
      for (let i = 0; i < 4; i++) ring(0.8, 3, 1.8 + i * 0.18, 0.14, i % 2 ? '#4a615a' : '#964e39')
      ctx.save()
      ctx.translate(0.8, 3)
      for (let i = 0; i < 16; i++) {
        line(i % 2 ? '#4a615a' : '#964e39', 0.19, [-0.19, 0.24], [0, i % 2 ? 1.24 : 1.67], [0.19, 0.24])
        ctx.rotate(tau / 16)
      }
      ctx.restore()
      break
    }
    case 'museum-1970s': {
      // Chalking out the seating plan on a repurposed games court.
      fill('#615752')
      rect(-7, -16, 14, 24, '#8b483a')
      rect(-3, -4, 6, 12, '#416459')
      line(chalk, 0.094, [-7, -16], [7, -16], [7, 8], [-7, 8], [-7, -16])
      rect(-7, -4, 14, 0.09, chalk)
      ring(0, -4, 1.9, 0.084, chalk)
      ring(0, 7, 4.6, 0.081, '#d8cda1')
      for (let i = 0; i < 30; i++) {
        const x = -4.4 + (i % 6) * 1.75,
          z = Math.floor(i / 6) * 1.37 - 0.4
        ring(x, z, 0.44, 0.035, '#f5e9dcaa')
        label(x, z, 0.38, String(i + 1), '#fbeadaed')
      }
      break
    }
    case 'museum-1980s': {
      // Drive-in parking pitches with grease marks and pairing numbers.
      fill('#4f4846')
      for (let j = 0; j < 3; j++) {
        const z = 6 - j * 8.8
        for (let i = 0; i < 10; i++) {
          const x = i * 3.3 - 15
          line('#e5cb83', 0.078, [x, z], [x + 1, z - 5.45], [x + 3.85, z - 5.45])
          label(x + 1.7, z + 0.44, 0.64, String.fromCharCode(65 + j) + (i + 1), '#e0c07e')
          patch(x + 2, z - 4, 0.8, '#251f29a8')
          patch(x + 2.3, z - 3.7, 0.34, '#17111380')
        }
      }
      break
    }
    case 'museum-1990s': {
      // A circular concrete cable well for each microwave dish foundation.
      lay(2.5, 1.25, ['#83918a', '#6b797d', '#788488', '#70787a'], 0.024)
      for (const [x, z, r] of [
        [-6, 3, 3.4],
        [5, 2, 2.9],
        [summit, -13, 4.5]
      ]) {
        ring(x, z, r, 0.24, '#363b3e')
        ring(x, z, r, 0.075, '#889295')
        dials(x, z, r + 0.16, 60, '#cb9653')
        for (let j = 1; j < 5; j++) ring(x, z, r - j * 0.13, 0.038, '#222f3f')
        for (let i = 0; i < 6; i++) line(pitch, 0.046, [x - r + i * 0.08, z], [x - r + i * 0.08, 10])
      }
      drain(0.4, -19, 0.56, 31)
      break
    }
    case 'gaussian-workshop': {
      // Cork turntable with registration targets and a metric check scale.
      lay(1, 2, ['#c9c1b4', '#cec5bb', '#c4b9ad'], 0.013, 0.5)
      ring(0, 2, 2.45, 4.95, '#837263')
      ring(0, 2, 4.94, 0.075, pitch)
      for (const r of [1, 3, 4.5]) ring(0, 2, r, 0.031, '#ecede0')
      dials(0, 2, 4.54, 120, chalk)
      for (const s of [-1, 1]) {
        for (let i = -17; i <= 10; i += 3) {
          const x = s * 5.5
          rect(x, i, 1, 1, chalk)
          rect(x, i, 0.5, 0.5, pitch)
          rect(x + 0.5, i + 0.5, 0.5, 0.5, pitch)
        }
        for (let j = 0; j < 60; j++) rect(-3 + j * 0.1, 0.125 + s, 0.098, 0.128, j % 2 ? pitch : chalk)
        line('#e4e5dd', 0.042, [s * 0.48, 1.7], [s * 0.49, 2.33], [s * 0.56, 2.65], [s * 0.45, 2.68])
      }
      break
    }
    case 'none': {
      // An old timber thrust stage in a clearing. The narrow crosses
      // mark downstage positions for the two performers.
      fill('#534633')
      for (let i = 0; i < 360; i++)
        patch(32 * rand() - 16, 32 * rand() - 20, 1 + rand() * 3, i % 2 ? '#6a794550' : '#27291344')
      ctx.save()
      ctx.beginPath()
      ctx.arc(0.1, 1.5, 6.73, 0, tau)
      ctx.clip()
      lay(0.27, 4.4, ['#855d37', '#7c552e', '#996b43', '#936743'], 0.019, 0.48)
      ctx.restore()
      for (const r of [6.61, 6.77]) ring(0.1, 1.5, r, 0.13, '#472f26')
      for (const s of [-1, 1]) {
        const x = s * 1.67,
          z = 4.97
        const c = s === 1 ? '#d39447' : '#99c7cc'
        line(c, 0.074, [x - 0.32, z - 0.29], [x + 0.3, z + 0.31])
        line(c, 0.074, [x + 0.31, z - 0.29], [x - 0.28, z + 0.28])
      }
      for (let i = 0; i < 180; i++) {
        const a = tau * rand(),
          r = 6 + rand() * 3
        rect(r * Math.cos(a), 1.5 + r * Math.sin(a), 0.12, 0.063, i % 2 ? '#ae763a' : '#4a311b')
      }
      break
    }
    case 'cinder-gate': {
      // Brick sorting yard, narrow-gauge post trolley rails.
      fill('#503a32')
      for (let i = 0; i < 40; i++) {
        const x = i * 0.91 - 17
        for (let j = -24; j <= 20; j++) {
          const z = j * 0.91 - 3
          const colors = ['#733a2e', '#985a41', '#904938', '#79453d']
          rect(x, z, 0.431, 0.88, colors[Math.floor(rand() * 4)])
          rect(x + 0.454, z, 0.43, 0.43, colors[Math.floor(rand() * 4)])
          rect(x + 0.454, z + 0.45, 0.43, 0.43, colors[Math.floor(rand() * 4)])
        }
      }
      for (const x of [-5.8, 2.7]) {
        for (const s of [-1, 1]) {
          const xx = x + s * 0.58
          line('#322928', 0.22, [xx, 13], [xx, 2], [xx - 2, -10], [xx - 5, -20])
          line('#a59172', 0.087, [xx, 13], [xx, 2], [xx - 2, -10], [xx - 5, -20])
        }
      }
      for (const [x, z] of stalls(id)) patch(x, z + 1, 4, '#170c0bc0')
      break
    }
    case 'tidewatch': {
      // Wet concrete caissons with a rusting slot drain. The rescue crew
      // paints the edge of the slipway yellow, grading to bare rock.
      lay(3.5, 2.56, ['#637278', '#607678', '#526165', '#525f67'], 0.068, 0.5)
      for (const s of [-1, 1]) {
        rect(4.5 * s, -20, 0.126, 33, '#e7aa3c')
        drain(5.2 * s, -19, 0.25, 31)
        for (let j = -19; j < 13; j += 1.56) rect(4.8 * s, j, 0.09, 0.73, '#d5d1b6')
      }
      for (let z = -16; z < 11; z += 0.43) rect(-3.8, z, 7.6, 0.033, '#262e36cc')
      for (let i = 0; i < 190; i++) patch(rand() * 31 - 15, rand() * 32 - 20, 1 + 2 * rand(), '#09283956')
      footprints(24, [-3, 9], [counter, -4], '#19262d8c')
      break
    }
    case 'aurora-post': {
      // Two snowmobile treads bank away from a return line of boots.
      fill('#c1d5de')
      for (let i = 0; i < 420; i++)
        patch(rand() * 31 - 15, rand() * 32 - 20, 2, rand() > 0.5 ? '#6f9ebf39' : '#e3e3e449')
      for (let i = 0; i < 152; i++) {
        const z = 13 - i * 0.22,
          x = 2 * Math.cos(z * 0.24) - 1
        for (const s of [-1, 1]) {
          const xx = x + s * 0.65
          rect(xx, z, 0.285, 0.224, '#42667c8b')
          line('#a2bcc9', 0.067, [xx, z], [xx + 0.16, z + 0.084], [xx + 0.29, z])
        }
      }
      footprints(33, [-3, 9], [counter, -4], '#345775c4')
      footprints(32, [counter, -4], [summit, -13], '#517c9bd7')
      break
    }
    case 'storm-orchard': {
      fill('#6e7135')
      for (let i = 0; i < 300; i++)
        patch(rand() * 31 - 15, rand() * 32 - 20, 2, rand() > 0.5 ? '#46401789' : '#898f5488')
      // The cart backed up to the press and left two muddy ruts.
      for (let j = 0; j < 110; j++) {
        const z = 12 - j * 0.23,
          x = 4 * Math.sin(1.72 + z * 0.27) + 0.37 * z
        for (const s of [-1, 1]) {
          patch(x + s * 0.71, z, 0.77, '#874e2a9d')
          patch(x + s * 0.71, z, 0.27, '#321c12b3')
        }
      }
      for (const [x, z] of stalls(id)) patch(x, z + 0.5, 2.55, '#56351cec')
      break
    }
    case 'star-ferry': {
      // Transfer ring petals, recessed fasteners and two approach axes.
      lay(2.6, 3.2, ['#58606a', '#435565', '#475863', '#5f6d79'], 0.048)
      for (let x = -16; x < 16; x += 2.6)
        for (let z = -20; z < 13; z += 3.2) {
          rect(x + 0.065, z + 0.07, 2.41, 3.01, '#11162359')
          rect(x + 0.103, z + 0.11, 2.33, 2.92, '#b1cde131')
          for (let j = 0; j < 2; j++)
            for (let i = 0; i < 2; i++) ring(x + 0.18 + i * 2.18, z + 0.19 + j * 2.78, 0.054, 0.042, pitch)
        }
      for (const r of [3.36, 4.3, 8.17]) {
        ring(-0.55, 2.2, r, 0.37, '#172027')
        ring(-0.55, 2.2, r, 0.054, '#72ceee')
        dials(-0.55, 2.2, r + 0.21, 80, amber)
      }
      for (const s of [-1, 1])
        for (let j = -18; j < 11; j += 1.48) line('#cd8d3c', 0.15, [-0.5 + s * 1.4, j], [-0.5 + s * 0.87, j - 0.54])
      label(-0.5, 2.2, 1.26, 'T-02')
      break
    }
    default: {
      const unplanned: never = id
      throw new Error('Missing court plan ' + unplanned)
    }
  }
  // Contact dirt at the footprint of each working object and the drainage
  // shadows under the canopy are on the same grade, including the crossfall.
  for (const [x, z] of stalls(id)) {
    for (let i = -1; i <= 1; i++) patch(x + i * 0.88, z, 1.45, '#0d0c17b5')
  }
  patch(summit, -13, 1.38, '#100e19b5')
  patch(side * (5.1 + bend * 0.69), 1, 1.57, '#110e158f')
  patch(-side * (7.65 - 0.64 * bend), -1, 1.15, '#110e158f')
  for (let i = 0; i < 235; i++) {
    const x = rand() * 31 - 15.5,
      z = rand() * 32 - 19.5
    patch(x, z, 0.52 + rand() * 1.86, i % 2 ? '#1e151924' : '#f2e5ca12')
  }
  // Uneven edge wear to keep painted lines from looking freshly printed.
  for (let j = 0; j < 3000; j++)
    rect(
      rand() * 31 - 15.5,
      rand() * 32 - 19.5,
      0.022 + rand() * 0.13,
      0.028 + rand() * 0.053,
      j % 3 ? '#130f1831' : '#ded3b745'
    )
  ctx.restore()
}
