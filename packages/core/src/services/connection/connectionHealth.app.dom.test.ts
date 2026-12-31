import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchConnectionHealth } from './connectionHealth'

type Shell = Window & { Capacitor?: unknown; __TAURI_INTERNALS__?: unknown }

const inTheApp = (platform = 'ios') => {
  ;(window as Shell).Capacitor = { isNativePlatform: () => true, getPlatform: () => platform }
}
const onTheDesktop = () => {
  ;(window as Shell).__TAURI_INTERNALS__ = {}
}

afterEach(() => {
  delete (window as Shell).Capacitor
  delete (window as Shell).__TAURI_INTERNALS__
  vi.unstubAllGlobals()
})

describe('Check connection in the apps', () => {
  // An app has no server of its own: a bare path reached its bundled files and failed with no hint.
  it('asks for a full address instead of checking a bare path', async () => {
    inTheApp()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchConnectionHealth('proxy', { url: '/api/chat' })).rejects.toThrow(
      'Enter your server’s chat address, such as https://example.com/api/chat'
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  // A web view says only "Load failed" for a refused connection, a bad certificate and CORS alike.
  it('says which host could not be reached, and what the server must allow', async () => {
    inTheApp()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Load failed')))

    const check = fetchConnectionHealth('proxy', { url: 'https://box.example/api/chat' })

    await expect(check).rejects.toThrow(/^Could not reach box\.example\./)
    await expect(check).rejects.toThrow(`add ${window.location.origin} to the proxy’s APP_ALLOWED_ORIGINS`)
  })

  it('leaves the web build checking its own server as before', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchConnectionHealth('proxy', { url: '/api/chat' })).rejects.toThrow('Failed to fetch')
    expect(fetchMock).toHaveBeenCalledWith('/api/health', expect.anything())
  })
})

describe('An Ollama server that cannot be reached', () => {
  const problem = async (url: string) => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    return fetchConnectionHealth('ollama', { url }).then(
      () => '',
      (error: Error) => error.message
    )
  }

  // Ollama refuses the Windows app until its owner adds the app's origin, and nobody can guess that.
  it.each(['http://localhost:11434', 'http://127.0.0.1:11434', 'https://ollama.example'])(
    'may have to allow the app, and the message has the exact origin: %s',
    async (url) => {
      onTheDesktop()
      vi.stubGlobal('location', new URL('http://tauri.localhost/'))
      expect(await problem(url)).toBe(
        `Could not reach Ollama at ${url}. Check that it is running, and that it allows this app: ` +
          'add http://tauri.localhost to its OLLAMA_ORIGINS, then start it again.'
      )
    }
  )

  // Ollama 0.40.25 ends with "bad origin" when it is started with capacitor://localhost.
  it.each([
    ['capacitor://localhost', 'capacitor://*'],
    ['tauri://localhost', 'tauri://*']
  ])('gets a star for %s, without which it does not start', async (origin, added) => {
    vi.stubGlobal('location', { origin, protocol: new URL(origin).protocol })
    expect(await problem('https://ollama.example')).toContain(`: add ${added} to its OLLAMA_ORIGINS`)
  })

  it.each(['http://192.0.2.1:11434', 'http://localhost.example:11434'])(
    'is out of reach of the desktop app over plain http on another computer: %s',
    async (url) => {
      onTheDesktop()
      expect(await problem(url)).toBe(
        `Could not reach Ollama at ${url}. This app uses plain http only with localhost and 127.0.0.1. ` +
          'A server on another computer needs an https address.'
      )
    }
  )

  it('is out of reach of the Android app over plain http anywhere', async () => {
    inTheApp('android')
    expect(await problem('http://localhost:11434')).toBe(
      'Could not reach Ollama at http://localhost:11434. This app uses https addresses only.'
    )
    expect(await problem('https://ollama.example')).toContain('OLLAMA_ORIGINS')
  })

  it.each(['http://192.0.2.1:11434', 'http://ollama.example:11434'])(
    'is out of reach of the iPhone app over plain http: %s',
    async (url) => {
      inTheApp('ios')
      expect(await problem(url)).toBe(
        `Could not reach Ollama at ${url}. iOS blocks plain http to most servers. Give this one an https address.`
      )
    }
  )

  it('says nothing about plain http where no rule of the app stops it', async () => {
    expect(await problem('http://192.0.2.1:11434')).toContain('OLLAMA_ORIGINS')
    inTheApp('ios')
    expect(await problem('http://my-mac.local:11434')).toContain('OLLAMA_ORIGINS')
  })
})
