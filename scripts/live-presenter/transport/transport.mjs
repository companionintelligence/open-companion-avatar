// Select a codec at the start of a turn. A new H.264 stream always starts
// with a keyframe. Never splice a delta frame into a different decoder state.
const percentile = values => [...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1] ?? 0
const rounded = n => Math.round(n*1000)/1000

export function diagnostics(packets) {
  // Both clocks are monotonic but on different hosts. Subtract each host's
  // frame-zero timestamp before computing any differences.
  const first = packets[0]
  const stats = {frames:packets.length, wire_bytes:0, decoded_bytes:0,
    relay_over_40:0, relay_p95_ms:0, relay_peak_ms:0, source_late:0, late:0,
    worst_lag_ms:0, excess_p95_ms:0}
  const relay=[], extra=[]
  for(const [seq,received,sent,wire,bytes,cpu] of packets) {
    const deadline = seq*40
    const producer = sent - first[2]
    const arrival = received - first[1]
    relay.push(cpu)
    extra.push(Math.max(0,arrival-producer))
    stats.wire_bytes+=wire
    stats.decoded_bytes+=bytes
    stats.relay_peak_ms=Math.max(stats.relay_peak_ms,cpu)
    stats.worst_lag_ms=Math.max(stats.worst_lag_ms,arrival-deadline)
    stats.relay_over_40+=Number(cpu>40)
    stats.source_late+=Number(producer>deadline)
    stats.late+=Number(arrival>deadline)
  }
  stats.relay_p95_ms=rounded(percentile(relay))
  stats.excess_p95_ms=rounded(percentile(extra))
  return stats
}
