// Embed binary data only. Do not interpolate user supplied file names,
// material names, prompts or any other model text into the document.
export async function standaloneCloth(model: Blob) {
  const response = await fetch('/assets/studio-v1/standalone-cloth.txt', { mode: 'same-origin', redirect: 'error' })
  if (!response.ok) throw new Error('Missing cloth template')
  const template = await response.text()
  const parts = template.split('DATA_GLB_BASE64')
  if (parts.length !== 2 || !parts[0].includes('id="embedded" data-avatar')) throw new Error('Invalid cloth template')
  const chunks: BlobPart[] = [parts[0]]
  // Multiples of three avoid intermediate padding. Keep each conversion
  // small enough for browsers with a low argument limit.
  const bytes = new Uint8Array(await model.arrayBuffer())
  const step = 3 * 8192
  for (let i = 0; i < bytes.length; i += step) chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + step))))
  chunks.push(parts[1])
  return new Blob(chunks, { type: 'text/html;charset=utf-8' })
}
