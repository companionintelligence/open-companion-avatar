// The template and executable are fixed at build time. Only base64 data
// goes into the generated document, including when the credit contains HTML.
export function livePage(bytes: ArrayBuffer, voice?: ArrayBuffer) {
  const runtime = document.getElementById('offline-player')!
  const template = new TextDecoder().decode(Uint8Array.from(atob(runtime.textContent!), (c) => c.charCodeAt(0)))
  const parts = template.split(/__MODEL_BYTES__|__VOICE_BYTES__/)
  if (parts.length !== 3) throw Error('Missing live viewer')
  const body: string[] = [parts[0]]
  for (const [i, buffer] of [bytes, voice].entries()) {
    if (buffer) {
      const data = new Uint8Array(buffer)
      // Multiple of three so only the final chunk may include padding.
      for (let j = 0; j < data.length; j += 24576) body.push(btoa(String.fromCharCode(...data.subarray(j, j + 24576))))
    }
    body.push(parts[i + 1])
  }
  return new Blob(body, { type: 'text/html;charset=utf-8' })
}
