import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

import { bay07 } from '../../../../packages/core/src/components/scene/environment/scenes/bay07'
import { getAvatarCatalog, getIdleClip } from '../../../../packages/core/src/services/animation/config/animationClips'

const index = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const script = index.match(/<script id="bay07-preload">([\s\S]*?)<\/script>/)![1]
const entrance = 'https://opencompanion.org/?live=june&env=retrofutura'

function hints(url: string, navigator: object = {}) {
  const links: HTMLLinkElement[] = []
  runInNewContext(script, {
    URLSearchParams,
    location: new URL(url),
    navigator,
    document: {
      createElement: (tag: string) => ({ tag }),
      head: { append: (link: HTMLLinkElement) => links.push(link) }
    }
  })
  return links
}

describe('live Bay 07 entrance', () => {
  it('hints exactly the three public startup files before the app module with matching fetch credentials', () => {
    expect(index.indexOf(script)).toBeLessThan(index.indexOf('<script type="module"'))
    const room = readFileSync(
      new URL('../../../../packages/core/src/components/scene/environment/Bay07.tsx', import.meta.url),
      'utf8'
    ).match(/useGLTF\(['"]([^'"]+)/)![1]
    const idle = getIdleClip(getAvatarCatalog(false, true, true)).path
    const links = hints(entrance)
    expect(links.map((link) => link.href)).toEqual([bay07.host, idle, room])
    for (const link of links) {
      expect(link).toMatchObject({
        tag: 'link',
        rel: 'preload',
        as: 'fetch',
        crossOrigin: 'anonymous',
        fetchPriority: 'low'
      })
      expect(link.href).toMatch(/^\/assets\/.*\.glb$/)
    }
  })

  it('avoids speculative transfers on constrained devices and connections', () => {
    expect(hints(entrance, { connection: { saveData: true } })).toEqual([])
    expect(hints(entrance, { connection: { effectiveType: '2g' } })).toEqual([])
    expect(hints(entrance, { connection: { effectiveType: 'slow-2g' } })).toEqual([])
    expect(hints(entrance, { deviceMemory: 2 })).toEqual([])
    expect(hints(entrance, { deviceMemory: 4, connection: { effectiveType: '4g' } })).toHaveLength(3)
  })

  it('skips unrelated scenes, shells and modes', () => {
    for (const other of [
      'https://opencompanion.org/live',
      'https://opencompanion.org/?env=retrofutura',
      'https://opencompanion.org/?live=june&env=museum-1960s',
      'https://opencompanion.org/?live=june',
      entrance.replace('opencompanion.org', 'localhost'),
      entrance + '&walk',
      entrance + '&duet',
      entrance + '&story'
    ])
      expect(hints(other)).toEqual([])
  })
})
