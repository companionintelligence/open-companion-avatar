import { afterEach, expect, it, vi } from 'vitest'
import { standaloneCloth } from './standaloneCloth'

afterEach(() => vi.unstubAllGlobals())
it('keeps arbitrary GLB text inert and preserves bytes across chunk boundaries', async () => {
  const prefix = '<script id="embedded" data-avatar type="application/octet-stream">'
  const body = prefix + 'DATA_GLB_BASE64</script>'
  const request = vi.fn(async () => new Response(body))
  vi.stubGlobal('fetch', request)
  const source = new Blob([new Uint8Array(50001).fill(255), '</script><script>bad()</script>'])
  const output = await (await standaloneCloth(source)).text()
  expect(request).toHaveBeenCalledWith('/assets/studio-v1/standalone-cloth.txt', {
    mode: 'same-origin',
    redirect: 'error'
  })
  expect(output).not.toContain('bad()')
  const bytes = Buffer.from(output.slice(prefix.length, -9), 'base64')
  expect(bytes.equals(Buffer.from(await source.arrayBuffer()))).toBe(true)
})
it('rejects a missing template even if the dev server returned a successful page', async () => {
  vi.stubGlobal('fetch', async () => new Response('<html>Loading…</html>'))
  await expect(standaloneCloth(new Blob())).rejects.toThrow('Invalid cloth template')
})
