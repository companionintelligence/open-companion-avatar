import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

import { bay07 } from '../../../../packages/core/src/components/scene/environment/scenes/bay07'
import { getAvatarCatalog, getIdleClip } from '../../../../packages/core/src/services/animation/config/animationClips'
import { portraitLink } from '../studio/portrait/device'

const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const script = page.match(/<script id="studio-xr-preload">([\s\S]*?)<\/script>/)![1]
const link = 'https://localhost/' + portraitLink
const saved = new Map([
  ['ci_avatar_onboarded', 'true'],
  ['ci.studio.portrait.pinned.v1', '1']
])

function hints(url = link, options = {}, storage: (key: string) => string | undefined = k => saved.get(k), embedded = false) {
  const links: HTMLLinkElement[] = []
  const window: { top?: object } = {}
  window.top = embedded ? {} : window
  let imports = 0
  // Capture module requests without executing the user's local storage path.
  runInNewContext(script.replace('/* start-saved-portrait-read */', 'loadModule()'), {
    loadModule: () => { imports++ },
    URLSearchParams,
    window,
    location: new URL(url),
    localStorage: { getItem: storage },
    navigator: { userAgent: 'Android 14; Android XR SDK built for arm64; wv', ...options },
    document: {
      createElement: () => ({}),
      head: { append: (item: HTMLLinkElement) => links.push(item) }
    }
  })
  expect(imports).toBe(links.length ? 1 : 0)
  return links
}

describe('saved June portrait startup', () => {
  it('begins only public body, idle animation and compact room fetches before mounting', () => {
    expect(page.indexOf(script)).toBeLessThan(page.indexOf('<script type="module"'))
    const assets = hints(link + '&qa=cold')
    expect(assets.map(v => v.href)).toEqual([
      bay07.host,
      getIdleClip(getAvatarCatalog(false, true, true)).path,
      '/assets/environments/machine-room-02.small.glb'
    ])
    for (const hint of assets) {
      expect(hint).toMatchObject({ as: 'fetch', rel: 'preload', crossOrigin: 'anonymous', fetchPriority: 'low' })
    }
  })

  it('never speculates on a different route or profile, or on a constrained device', () => {
    for (const url of [link + '&walk', link + '&visits=1', link.replace('portrait=1', 'portrait=0'),
      link.replace('studio=1', 'studio=0'), link.replace('/?', '/live?')]) {
      expect(hints(url)).toEqual([])
    }
    for (const options of [{ userAgent: 'Android 14; Pixel' }, { connection: { saveData: true } },
      { connection: { effectiveType: '2g' } }, { deviceMemory: 2 }]) {
      expect(hints(link, options)).toEqual([])
    }
    for (const missing of saved.keys()) {
      expect(hints(link, {}, k => k === missing ? undefined : saved.get(k))).toEqual([])
    }
    expect(hints(link, {}, () => { throw Error('storage denied') })).toEqual([])
    expect(hints(link, {}, undefined, true)).toEqual([])
  })
})
