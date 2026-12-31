// Holds for every role. An answer is cut off at 82 tokens (pool), so the longer one has a limit too.
export const care =
  ' You are an AI. Never claim to be human. If the visitor talks about suicide or self-harm, leave the role aside and answer calmly and with care, in up to 45 words. Point them to a crisis line: nine eight eight, by call or text, in the US and Canada, or find a helpline dot com anywhere else. If somebody is in danger right now, leave the role aside too and tell them to call their local emergency number at once.'

// Send a complete, meaningful phrase to the synthesizer while the model is still decoding.
export function partition(buffer, done = false, first = false, immediate = false) {
  const phrases = []
  buffer = buffer.replace(/[*#`_]/g, '').replace(/\s+/g, ' ')
  while (buffer.trim()) {
    const boundary = /[.?!;:](?=\s)|,\s(?=\S)/g
    let end = 0,
      m
    while ((m = boundary.exec(buffer))) {
      const a = buffer.slice(0, m.index)
      // A short lead-in can reach speech while the rest is still decoding.
      // Avoid tiny fragments and keep subsequent clauses together.
      const shortLead = first && !phrases.length && a.trim().length >= 16
      if ((m[0].includes(',') || m[0] === ':') && a.trim().split(/\s+/).length < (shortLead ? 3 : 5)) continue
      if (/\b(Mr|Ms|Dr|Mrs|St|e\.g|i\.e)$/i.test(a)) continue
      end = m.index + 1
      break
    }
    // In live speech mode, send a short, meaningful lead before an adjunct.
    // Wait for a complete connector, so a token like "for" in "format" cannot split it.
    if (!end && immediate && first && !phrases.length) {
      const head = /^(.{12,45}?)\s+(?:before|because|while|when|with|from|including|without|using|into|for|on|and|but|then)\s/i.exec(buffer)
      if (head && head[1].trim().split(/\s+/).length >= 3 && !/\d[.,]?$/.test(head[1])) end = head[1].length
    }
    // Split a long opening at a natural pause, without waiting for the second clause.
    if (!end && first && !phrases.length && buffer.length > 28) {
      const split =
        /^(.{21,60}?)\s+(?:before|because|while|when|with|and|so|but|that|as|then|if|for|to|from|which|or|including|without)\s/i.exec(
          buffer
        )
      if (split) end = split[1].length
      else if (buffer.length >= 70) end = buffer.lastIndexOf(' ', 49)
      if (end < 1) end = 0
    }
    if (!end && buffer.length > 104) end = buffer.lastIndexOf(' ', 103) > 20 ? buffer.lastIndexOf(' ', 103) : 103
    if (!end && !done) break
    if (!end) end = buffer.length
    const sentence = buffer.slice(0, end).trim()
    if (/[\p{L}\p{N}]/u.test(sentence)) phrases.push(sentence)
    buffer = buffer.slice(end).trimStart()
  }
  return { phrases, rest: buffer.trim() ? buffer : '' }
}

export async function* rows(body) {
  let buffer = ''
  const decoder = new TextDecoder()
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    if (buffer.length > 65536) throw Error('Oversize response')
    const complete = buffer.split('\n')
    buffer = complete.pop()
    for (const line of complete) if (line.trim()) yield JSON.parse(line)
  }
  buffer += decoder.decode()
  if (buffer.trim()) yield JSON.parse(buffer)
}
