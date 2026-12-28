// Browser-only transport proof. Both peers are created in this page.
// No SDP, ICE addresses, video or authorization data leave the test harness.
export async function openLocalLink(source, format, bitrate = 2500000, maxFramerate = 30) {
  if (!['H264', 'VP8', 'JPEG'].includes(format)) throw Error('Unknown format')
  if (!Number.isInteger(bitrate) || bitrate < 100000 || bitrate > 10000000) throw Error('Bad bitrate')
  if (![30, 60].includes(maxFramerate)) throw Error('Bad frame rate')
  const create = () => new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' })
  const tx = create()
  const rx = create()
  let channel, sink, track
  const video = document.createElement('video')
  video.autoplay = video.muted = video.playsInline = true
  const close = () => {
    track?.stop()
    channel?.close()
    video.srcObject = null
    tx.close()
    rx.close()
  }
  // Exchange only matching peers' host candidates, without a signaling service.
  async function exchange(sender, receiver, description) {
    const candidates = []
    const gathered = new Promise((resolve) => {
      sender.onicecandidate = ({ candidate }) => {
        if (!candidate) resolve()
        else if (candidate.type === 'host') candidates.push(candidate)
      }
    })
    await sender.setLocalDescription(description)
    await receiver.setRemoteDescription(description)
    await gathered
    for (const candidate of candidates) await receiver.addIceCandidate(candidate)
  }
  let timeout
  try {
    const connected = new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(Error('Local ICE timed out')), 12000)
      if (format === 'JPEG') {
        channel = tx.createDataChannel('ordered-jpeg', { ordered: true })
        rx.ondatachannel = ({ channel }) => {
          sink = channel
          sink.binaryType = 'arraybuffer'
          if (sink.readyState === 'open') resolve()
          else sink.onopen = resolve
        }
      } else {
        const caps = RTCRtpSender.getCapabilities('video').codecs
        const choices = caps.filter(
          (c) =>
            c.mimeType === 'video/' + format &&
            (format !== 'H264' || c.sdpFmtpLine?.includes('packetization-mode=1')),
        )
        if (!choices.length) return reject(Error('Missing codec ' + format))
        const stream = source.captureStream(0)
        track = stream.getVideoTracks()[0]
        if (!track.requestFrame) return reject(Error('Explicit capture unavailable'))
        track.contentHint = 'motion'
        const sender = tx.addTransceiver(track, {
          direction: 'sendonly',
          streams: [stream],
          sendEncodings: [{ maxFramerate, maxBitrate: bitrate }],
        })
        sender.setCodecPreferences(choices)
        rx.ontrack = ({ streams, receiver }) => {
          video.srcObject = streams[0]
          if ('playoutDelayHint' in receiver) receiver.playoutDelayHint = 0
        }
        rx.onconnectionstatechange = () => {
          if (rx.connectionState === 'connected') resolve()
          if (rx.connectionState === 'failed') reject(Error('Local connection failed'))
        }
      }
    })
    const negotiate = async () => {
      await exchange(tx, rx, await tx.createOffer())
      await exchange(rx, tx, await rx.createAnswer())
    }
    await Promise.all([negotiate(), connected])
    return {
      tx,
      rx,
      channel,
      sink,
      video,
      close,
      capture() {
        track.requestFrame()
      },
    }
  } catch (err) {
    close()
    throw err
  } finally {
    clearTimeout(timeout)
  }
}

// A pixel clock survives chroma subsampling, retransmits, and dropped frames.
// Both copies must agree, including start & stop sentinels.
export function stamp(context, index, left = 0) {
  if (!Number.isInteger(index) || index < 1 || index > 255) throw Error('Invalid sequence')
  for (let bit = 0; bit < 10; bit++) {
    const light = bit === 0 || (bit < 9 && index & (1 << (bit - 1)))
    for (let row = 0; row < 2; row++) {
      context.fillStyle = Boolean(light) !== Boolean(row) ? 'white' : 'black'
      context.fillRect(left + bit * 12, row * 12, 12, 12)
    }
  }
}

export function readStamp(context, left = 0) {
  const { data } = context.getImageData(left, 0, 120, 24)
  let word = 0
  for (let bit = 0; bit < 10; bit++) {
    const pos = 4 * (120 * 6 + bit * 12 + 6)
    const contrast = data[pos] - data[pos + 4 * 120 * 12]
    if (Math.abs(contrast) < 96) return null
    if (contrast > 0) word |= 1 << bit
  }
  return word & 1 && word < 512 ? word >>> 1 || null : null
}

export function summarize(total, samples) {
  const observed = new Map()
  let repeats = 0,
    outOfOrder = 0,
    highest = 0,
    invalid = 0
  for (const { index, sent, received } of samples) {
    if (
      !Number.isInteger(index) ||
      index < 1 ||
      index > total ||
      !Number.isFinite(sent) ||
      !Number.isFinite(received) ||
      received < sent
    ) {
      invalid++
      continue
    }
    if (observed.has(index)) {
      repeats++
      continue
    }
    if (index < highest) outOfOrder++
    highest = Math.max(index, highest)
    observed.set(index, received - sent)
  }
  const ms = Array.from(observed.values()).sort((a, b) => a - b)
  if (!ms.length) throw Error('No verified pictures')
  const percentile = (p) => +ms[Math.ceil(ms.length * p) - 1].toFixed(2)
  const missing = Array.from({ length: total }, (_, i) => i + 1).filter((i) => !observed.has(i))
  return {
    total,
    distinct: ms.length,
    missing,
    repeats,
    outOfOrder,
    invalid,
    firstMs: observed.has(1) ? +observed.get(1).toFixed(2) : null,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: percentile(1),
  }
}
