// A portrait worker without a model. First argument: the dialect. Draws the turn number as its picture.
const lines = process.argv[2] === 'lines'
const say = (header, body = '') =>
  process.stdout.write(
    lines ? JSON.stringify({ ...header, ...(body && { jpeg: Buffer.from(body).toString('base64') }) }) + '\n'
      : JSON.stringify({ ...header, bytes: body.length }) + '\n' + body
  )
let buffer = Buffer.alloc(0)
let stopped
let samples = 0
function draw(id, count) {
  const turn = lines ? id.replace(/\.[0-9a-z]+$/, '') : id
  if (id.startsWith('crash')) process.exit(3)
  // A held turn waits for its stop, like one that was interrupted while it drew.
  const total = id.startsWith('hold') ? 1 : Math.ceil(count / 960)
  for (let index = 0; index < total; index++)
    say(lines ? { event: 'frame', id, seq: index, pts_ms: index * 40 } : { op: 'frame', id, index }, turn + ':' + index)
  if (!id.startsWith('hold')) say(lines ? { event: 'end', id, frames: total } : { op: 'done', id })
}
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk])
  for (;;) {
    const end = buffer.indexOf(10)
    if (end < 0) return
    const request = JSON.parse(buffer.subarray(0, end))
    const size = request.op === 'speech' ? request.samples * 2 : 0
    if (buffer.length < end + 1 + size) return
    buffer = buffer.subarray(end + 1 + size)
    if (request.op === 'start') samples = 0
    if (request.op === 'audio') samples += Buffer.from(request.pcm, 'base64').length / 2
    if (request.op === 'end') draw(request.id, samples)
    if (request.op === 'speech') draw(request.id, request.samples)
    if (request.op === 'stop' || request.op === 'cancel') stopped = request.id
    // Late pictures of a stopped turn. Real workers can send a few.
    if (stopped) say(lines ? { event: 'frame', id: stopped, seq: 1 } : { op: 'frame', id: stopped, index: 1 }, 'late')
    stopped = undefined
  }
})
process.stdin.on('end', () => process.exit())
say(lines ? { event: 'warm' } : { op: 'ready', side: 512 }, 'still')
