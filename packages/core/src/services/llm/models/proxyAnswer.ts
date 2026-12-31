/**
 * Filter each turn before it reaches speech, captions or the transcript. A tag
 * can straddle any number of proxy events. Keep at most an undecided tag prefix,
 * never the hidden body. Discard a dangling prefix or open block at end of turn.
 */
export function createProxyAnswer() {
  let depth = 0
  let prefix = ''
  let opening = true
  let sawMarker = false

  return (fragment: string) => {
    let visible = ''
    if (!prefix && !fragment.includes('<')) {
      if (!depth) visible = fragment
    } else {
      for (const char of fragment) {
        if (prefix) {
          const candidate = (prefix + char).toLowerCase()
          if (candidate === '<think>' || candidate === '</think>') {
            // Some upstreams omit the opening tag but still send a closing tag.
            depth = candidate === '<think>' ? depth + 1 : Math.max(0, depth - 1)
            sawMarker = true
            prefix = ''
            continue
          }
          if ('<think>'.startsWith(candidate) || '</think>'.startsWith(candidate)) {
            prefix += char
            continue
          }
          if (!depth) visible += prefix
          prefix = ''
        }
        if (char === '<') prefix = char
        else if (!depth) visible += char
      }
    }

    if (opening) {
      // A stripped marker often leaves blank lines ahead of the first words.
      if (!visible.trimStart()) return ''
      opening = false
      if (sawMarker) return visible.trimStart()
    }
    return visible
  }
}
