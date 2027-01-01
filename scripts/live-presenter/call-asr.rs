// Private call worker. The gateway supplies two verified models once, then one
// length-prefixed 16 kHz mono s16le clip per job. No file or network access.
#![forbid(unsafe_code)]

use std::io::{self, Read, Write};
use tinyasr::{Files, Models, Transcription};

fn packet(input: &mut impl Read, min: usize, max: usize) -> io::Result<Vec<u8>> {
    let mut header = [0; 4];
    input.read_exact(&mut header)?;
    let n = u32::from_le_bytes(header) as usize;
    if !(min..=max).contains(&n) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = vec![0; n];
    input.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut models = Models::load(Files {
        asr: &packet(&mut input, 1, 40_000_000)?,
        vad: &packet(&mut input, 1, 3_000_000)?,
    })?;
    models.set_threads(4);
    writeln!(output, "ready")?;
    output.flush()?;
    loop {
        let bytes = match packet(&mut input, 8_000, 640_000) {
            Ok(data) if data.len() % 2 == 0 => data,
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            _ => return Err(io::Error::from(io::ErrorKind::InvalidData).into()),
        };
        let pcm: Vec<_> = bytes
            .chunks_exact(2)
            .map(|s| i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.)
            .collect();
        // Match Pocket's English full-context pass and greedy decoding.
        // Never reuse decoder, VAD or text state across recordings.
        let mut job = Transcription::new(&models, "en", 1)?;
        job.push(&pcm);
        job.finish();
        let words: Vec<_> = job.flatten().map(|word| word.text).collect();
        let text = words.join(" ").replace(['\n', '\r'], " ");
        writeln!(output, "words {text}")?;
        output.flush()?;
    }
}
