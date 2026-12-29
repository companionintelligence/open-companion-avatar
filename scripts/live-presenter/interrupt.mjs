// The visitor may already be speaking again while the old synthesizer drains.
// Keep only complete, heard phrases. Never splice a token or invent a word.
export class ReplyPlayback {
  #id
  #phrases = []
  #count = 0
  #cut = null
  #closed = false
  constructor(id) {
    if (typeof id !== 'string' || !id) throw Error('Missing turn id')
    this.#id = id
  }
  get interrupted() { return this.#cut !== null }
  record(text, offset, samples) {
    if (this.interrupted || this.#closed) return false
    if (typeof text !== 'string' || !text.trim() || offset !== this.#count ||
        !Number.isSafeInteger(samples) || samples < 1) throw Error('Invalid speech segment')
    this.#count += samples
    this.#phrases.push({ end: this.#count, text })
    return true
  }
  interrupt({ id, heardSamples }) {
    if (id !== this.#id || this.interrupted || this.#closed) return false
    if (!Number.isSafeInteger(heardSamples) || heardSamples < 0) throw Error('Invalid playback position')
    this.#cut = Math.min(this.#count, heardSamples)
    return true
  }
  finish() {
    if (!this.interrupted || this.#closed) return null
    this.#closed = true
    const heard = this.#phrases.filter(p => p.end <= this.#cut).map(p => p.text.trim()).join(' ')
    const suffix = '[Interrupted by visitor]'
    return {
      history: [heard.slice(0, 560), suffix].filter(Boolean).join(' '),
      ack: { event: 'interrupted', id: this.#id },
    }
  }
}
