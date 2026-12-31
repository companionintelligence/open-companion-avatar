// Local fallback for interactive text and camera answers. Only pass text
// through stdin. No shell, command-line utterances or persistent audio.
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function run(file, args, input, signal) {
  return new Promise((resolve, reject) => {
    const proc = execFile(file, args, { signal, encoding: 'buffer', timeout: 45000, maxBuffer: 6000000 }, (err, out) =>
      err ? reject(Error('Local speech failed')) : resolve(out)
    )
    proc.stdin.on('error', () => {}) // The exit callback handles failed execs.
    proc.stdin.end(input)
  })
}

export async function localSpeech(line, voice, signal) {
  const mac = process.platform === 'darwin'
  const male = voice?.[1] === 'm'
  const plain = line.replace(/[[\]\0]/g, ' ').trim() + '\n'
  const dir = mac ? await mkdtemp(join(tmpdir(), 'pocket-')) : null
  try {
    if (mac) {
      const source = join(dir, 'line.wav')
      await run(
        '/usr/bin/say',
        [
          '-v',
          male ? 'Daniel' : 'Samantha',
          '-o',
          source,
          '--file-format=WAVE',
          '--data-format=LEI16@24000',
          '--channels=1'
        ],
        plain,
        signal
      )
      return unpack(await readFile(source))
    }
    const input = await run('espeak-ng', ['--stdin', '--stdout', '-v', male ? 'en-us+m3' : 'en-us+f3'], plain, signal)
    return await run(
      'ffmpeg',
      ['-v', 'error', '-nostdin', '-i', 'pipe:0', '-ar', '24000', '-ac', '1', '-f', 's16le', 'pipe:1'],
      input,
      signal
    )
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true })
  }
}

// CoreAudio pads WAVs with a variable-length FLLR chunk.
export function unpack(buf) {
  let pcm = false
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    for (let pos = 12; pos + 8 <= buf.length; ) {
      const name = buf.toString('ascii', pos, pos + 4),
        size = buf.readUInt32LE(pos + 4)
      pos += 8
      if (pos + size > buf.length) break
      if (name === 'fmt ' && size >= 16) {
        pcm =
          buf.readUInt16LE(pos) === 1 &&
          buf.readUInt16LE(pos + 2) === 1 &&
          buf.readUInt32LE(pos + 4) === 24000 &&
          buf.readUInt16LE(pos + 14) === 16
      }
      if (name === 'data' && pcm && size && size % 2 === 0) return buf.subarray(pos, pos + size)
      pos += size + (size % 2)
    }
  }
  throw Error('Expected local mono PCM at 24 kHz')
}
