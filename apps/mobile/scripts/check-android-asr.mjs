// Score two Android decoder profiles on identical speech. Keep all paths and text out of the report.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function requireEvidence(value) {
  if (!value) throw new Error('Incomplete or inconsistent paired recognition evidence')
}

function words(text) {
  requireEvidence(typeof text === 'string' && text.length <= 2048)
  return text.toLowerCase().trim().split(/\s+/).filter(Boolean)
}

// Word-level Levenshtein distance. Aggregate edits and reference sizes before dividing.
function distance(ref, hyp) {
  let row = Array.from({ length: ref.length + 1 }, (_, i) => i)
  for (const word of hyp) {
    const next = [row[0] + 1]
    for (let i = 0; i < ref.length; i++) {
      next.push(Math.min(row[i + 1] + 1, next[i] + 1, row[i] + Number(word !== ref[i])))
    }
    row = next
  }
  return row[ref.length]
}

function summary() {
  return { exact: 0, errors: 0, falseTranscripts: 0, cpuMs: 0 }
}

export function compareSearch(manifest, results) {
  requireEvidence(Array.isArray(manifest) && manifest.length && Array.isArray(results))
  const profiles = ['existing', 'fast']
  const totals = { existing: summary(), fast: summary() }
  const cases = new Map()
  const hashes = new Set()
  let speech = 0,
    controls = 0,
    referenceWords = 0
  for (const { id, sha256, length, expected, group } of manifest) {
    requireEvidence(Number.isSafeInteger(id) && id >= 0 && !cases.has(id))
    requireEvidence(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256) && !hashes.has(sha256))
    requireEvidence(Number.isSafeInteger(length) && length > 0 && length % 2 === 0)
    const reference = words(expected)
    requireEvidence((reference.length === 0) === (group === 'nonSpeech'))
    referenceWords += reference.length
    if (reference.length) speech++
    else controls++
    cases.set(id, { sha256, length, reference, errors: new Map() })
    hashes.add(sha256)
  }
  requireEvidence(speech && results.length === 2 * cases.size)
  for (const { id, profile, bytes, sha256, result, cpuMs } of results) {
    const item = cases.get(id)
    requireEvidence(item && item.length === bytes && item.sha256 === sha256)
    requireEvidence(profiles.includes(profile) && !item.errors.has(profile))
    requireEvidence(Number.isFinite(cpuMs) && cpuMs > 0)
    const errors = distance(item.reference, words(result?.text))
    item.errors.set(profile, errors)
    const stats = totals[profile]
    stats.cpuMs += cpuMs
    if (item.reference.length) {
      stats.errors += errors
      if (!errors) stats.exact++
    } else if (errors) stats.falseTranscripts++
  }
  let exactGained = 0,
    exactLost = 0,
    newFalseTranscripts = 0
  for (const { reference, errors } of cases.values()) {
    requireEvidence(errors.size === 2)
    if (errors.get('existing') && !errors.get('fast') && reference.length) exactGained++
    if (!errors.get('existing') && errors.get('fast')) {
      if (reference.length) exactLost++
      else newFalseTranscripts++
    }
  }
  for (const stats of Object.values(totals)) {
    stats.cpuMs = Math.round(stats.cpuMs * 1000) / 1000
    stats.werPct = Number(((100 * stats.errors) / referenceWords).toFixed(3))
  }
  return {
    speech,
    controls,
    referenceWords,
    ...totals,
    exactGained,
    exactLost,
    newFalseTranscripts
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [manifest, ...logs] = process.argv.slice(2)
    const rows = logs.flatMap((log) =>
      readFileSync(log, 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line))
    )
    const score = compareSearch(JSON.parse(readFileSync(manifest, 'utf8')), rows)
    console.log(JSON.stringify(score, null, 2))
    if (score.exactLost || score.newFalseTranscripts || score.fast.errors > score.existing.errors)
      process.exitCode = 1
  } catch {
    console.error('Expected an Android clip manifest and complete paired JSONL decoder results')
    process.exitCode = 2
  }
}
