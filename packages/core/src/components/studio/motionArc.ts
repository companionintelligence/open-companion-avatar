export type Arc = { radius: number; length: number; facing: 'tangent' | 'inward' | 'outward' }

// Inward clockwise travel starts by stepping left while looking
// toward the center. Outward and forward clockwise travel start right.
export function arcLead(arc: Arc, turn: number) {
  return (arc.facing === 'inward' ? turn > 0 : turn < 0) ? 'right' : 'left'
}

// Interpret a dimension only in an explicit travelling curve. “Draw a
// circle”, a pivot, and an object to go around stay with the generator.
export function arcMeasure(cue: string, metres?: number) {
  if (
    metres === undefined ||
    !/\b(?:walk\w*|jog\w*|run(?:s|ning)?|march\w*|steps?)\b/.test(cue) ||
    !/\b(?:arc|curve|circle|semicircle|loop)\b/.test(cue) ||
    /\b(?:avoid|never|not|don't|without|obstacle\w*|tree|hurdle\w*|draw\w*|back\w*|uphill|downhill|stairs?|jump\w*|arm\w*|hand\w*|sidestep\w*)\b/.test(
      cue
    )
  )
    return
  const angle = cue.match(/(\d+(?:\.\d+)?)\s*(?:°|degrees?\b)/)
  const degrees = angle
    ? Number(angle[1])
    : /\bthree[ -]quarter/.test(cue)
      ? 270
      : /\bquarter\b/.test(cue)
        ? 90
        : /\b(?:half|semi[ -]?circle)\b/.test(cue)
          ? 180
          : /\b(?:circle|loop)\b/.test(cue)
            ? 360
            : undefined
  if (degrees === undefined) return
  if (degrees <= 0 || degrees > 360) throw new Error('Use an arc angle greater than zero and up to 360 degrees.')
  const sweep = (degrees * Math.PI) / 180
  const radius = /\bradius\b/.test(cue)
    ? metres
    : /\bdiameter\b/.test(cue)
      ? metres / 2
      : /\b(?:along|length|long)\b/.test(cue)
        ? metres / sweep
        : undefined
  if (radius === undefined) return
  if (radius < 0.5) throw new Error('Use a radius of at least 50 cm to leave room for both feet.')
  const left = /\b(?:left|(?:counter|anti)[ -]?clockwise)\b/.test(cue)
  const right = /\b(?:right|clockwise)\b/.test(cue.replace(/\b(?:counter|anti)[ -]?clockwise\b/g, ''))
  if (left && right) throw new Error('Choose one direction for each arc.')
  const turn = right ? -sweep : sweep
  // The existing trajectory solver propagates the end pose into every
  // following segment. Give it the chord, not the travelled arc length.
  const chord = degrees === 360 ? 0 : 2 * radius * Math.sin(sweep / 2)
  const facing: Arc['facing'] = /\bfac(?:e|ing) (?:towards? )?(?:the )?(?:cent(?:re|er)|inwards?)\b/.test(cue)
    ? 'inward'
    : /\bfac(?:e|ing) (?:outwards?|away from (?:the )?cent(?:er|re))\b/.test(cue)
      ? 'outward'
      : 'tangent'
  const offset = facing === 'tangent' ? 0 : ((facing === 'inward' ? -1 : 1) * Math.sign(turn) * Math.PI) / 2
  return { turn, bearing: turn / 2 + offset, metres: chord, arc: { radius, length: radius * sweep, facing } }
}

// Local coordinates relative to the initial facing (+Z). With +X on
// the avatar's left, a clockwise arc has a negative signed radius.
export function arcPoint(arc: Arc, turn: number, progress: number) {
  const angle = turn * progress
  if (arc.facing !== 'tangent') {
    const depth = arc.facing === 'inward' ? arc.radius : -arc.radius
    return { x: -depth * Math.sin(angle), z: depth * (1 - Math.cos(angle)), angle }
  }
  const radius = Math.sign(turn) * arc.radius
  return { x: radius * (1 - Math.cos(angle)), z: radius * Math.sin(angle), angle }
}
