import { randomUUID } from 'node:crypto'
import { isAbsolute, join } from 'node:path'
import { FPS, LinesWorker, RATE } from '../neural-host/drivers.mjs'

const samplesPerFrame = RATE / FPS

// Each process owns its model and one GPU. Only the caller holding the
// lease may send speech. The host's Pocket clock always drives playback.
export function flashPool(workers) {
  const slots = workers.map((worker) => {
    const slot = { worker, ready: false }
    worker.once('ready', ({ side }) => {
      slot.ready = side === 384
    })
    worker.once('exit', () => {
      slot.ready = false
      slot.lease?.close()
    })
    return slot
  })
  let next = 0
  return {
    available: () => slots.some((slot) => slot.ready && !slot.lease),
    take() {
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[next++ % slots.length]
        if (!slot.ready || slot.lease) continue
        const { worker } = slot
        const phrases = []
        let active
        function start() {
          if (active || !slot.ready) return
          active = phrases.find((p) => p.pcm)
          if (!active) return
          worker.speak(active.key, active.pcm)
          active.pcm = undefined
        }
        function frame({ id, index, jpeg }) {
          if (
            id !== active?.key ||
            !jpeg.length ||
            jpeg.length > 256000 ||
            !Number.isSafeInteger(index) ||
            index <= active.last ||
            index * samplesPerFrame >= active.length
          )
            return
          // Bound lookahead to four seconds per phrase even when capture stalls.
          if (active.frames.size < 100) active.frames.set(index, jpeg)
        }
        function done({ id }) {
          if (active?.key === id) {
            active = undefined
            start()
          }
        }
        function clear() {
          if (active && slot.ready) worker.stop(active.key)
          active = undefined
          for (const p of phrases) p.signal.removeEventListener('abort', clear)
          phrases.length = 0
        }
        worker.on('frame', frame)
        worker.on('done', done)
        const lease = {
          // Prepare without a turn id. No portrait, even an idle capture,
          // can select the result until speak confirms this exact clip.
          preview(clip, signal) {
            lease.begin({ offset: 0 }, clip.pcm, signal, clip)
          },
          begin({ id, offset }, base64, signal, clip) {
            if (signal.aborted || slot.lease !== lease) return
            const first = phrases[0]
            if (!offset && id && clip && first?.draft === clip) {
              first.signal.removeEventListener('abort', clear)
              first.signal = signal
              signal.addEventListener('abort', clear, { once: true })
              first.draft = undefined
              first.id = id
              return
            }
            if (!offset) clear()
            const pcm = Buffer.from(base64, 'base64')
            if (!pcm.length || pcm.length > 24000 * 2 * 20 || phrases.length >= 6) return
            phrases.push({
              id,
              offset,
              draft: id ? undefined : clip,
              key: randomUUID(),
              signal,
              pcm,
              length: pcm.length / 2,
              last: -1,
              frames: new Map(),
            })
            signal.addEventListener('abort', clear, { once: true })
            start()
          },
          deliver(send, jpeg, id, sample) {
            if (!id || slot.lease !== lease) return send(jpeg, id, sample)
            const p = phrases.find((p) => p.id === id && sample >= p.offset && sample < p.offset + p.length)
            if (!p) return send(jpeg, id, sample)
            // Capture time selects the current 40 ms interval. The phone
            // displays each generated frame at its actual PCM boundary.
            const current = Math.floor((sample - p.offset) / samplesPerFrame)
            for (const index of p.frames.keys()) if (index < current) p.frames.delete(index)
            // PhonePortrait accepts only increasing offsets. Preload up to
            // two frames but leave gaps open for Pocket at capture time.
            for (let index = Math.max(current, p.last + 1); index <= current + 2; index++) {
              const frame = p.frames.get(index)
              if (!frame && index > current) break
              p.last = index
              p.frames.delete(index)
              if (frame) send(frame.toString('base64'), id, p.offset + index * samplesPerFrame, 'flash')
              else send(jpeg, id, sample)
            }
          },
          close() {
            if (slot.lease !== lease) return
            clear()
            worker.off('frame', frame)
            worker.off('done', done)
            slot.lease = undefined
          },
        }
        slot.lease = lease
        return lease
      }
    },
    close() {
      for (const slot of slots) {
        slot.lease?.close()
        slot.ready = false
        slot.worker.close()
      }
    },
  }
}

export function loadFlash(root, env = process.env) {
  const executable = env.CALL_FLASHHEAD
  if (!executable) return
  if (!isAbsolute(executable)) throw Error('Expected an absolute FlashHead launcher path')
  const ids = (env.CALL_FLASH_GPUS ?? '0').split(',')
  if (new Set(ids).size !== ids.length || ids.length > 2 || ids.some((id) => !/^[0-9]$/.test(id)))
    throw Error('Expected one or two local FlashHead GPU indices')
  const photo = join(root, 'pocket/files/people/mara-big.jpg')
  return flashPool(
    ids.map(
      (id) =>
        new LinesWorker(executable, [id, photo, '--crop', '100', '--block', '16', '--steps', '4', '--jpeg-quality', '89'], {
          side: 384,
        })
    )
  )
}
