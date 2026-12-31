import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { containerTags } from './container-tags.mjs'

const candidate = { version: '1.2.0', tag: 'v1.2.0-rc.1' }
const commit = 'ab'.repeat(20)
for (const [app, workflow] of [['webxr','docker-publish'],['proxy','publish-proxy']]) {
  const image = 'ghcr.io/companionintelligence/ci-spatial-companion-' + app
  const tags = (ref, refType = 'tag') => containerTags({ candidate, image, commit, refType, ref })
  it(app+' limits a candidate to its exact tag, leaving stable aliases alone', () => {
    expect(tags(candidate.tag).tags).toBe(image + ':' + candidate.tag)
    expect(tags(candidate.tag).version).toBe(candidate.tag)
    expect(tags('main', 'branch').tags).toBe(image + ':sha-' + commit.slice(0, 12))
    expect(tags('v1.2.0').tags.split(',')).toContain(image + ':latest')
    for (const ref of ['v1.2.0-rc.2', 'v1.0.0', 'latest', 'v1.2.0\ninjected']) expect(()=>tags(ref)).toThrow()
  })
  it(app+' requires an explicit publication dispatch and records digest pins', () => {
    const source = readFileSync(new URL('../.github/workflows/'+workflow+'.yml', import.meta.url),'utf8')
    expect(source).toContain('default: false')
    expect(source).toContain('node scripts/container-tags.mjs')
    expect(source).toContain('steps.push.outputs.digest')
    const writeSteps=source.split(/^      - name: /m).filter(step=>/push: true|docker login/.test(step))
    expect(writeSteps.length).toBe(2)
    for (const step of writeSteps) expect(step).toContain("if: github.event_name == 'workflow_dispatch' && inputs.publish")
  })
}

it('are published from the tag of the desktop release, which makes it and refuses one that exists', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const release = read('.github/workflows/native-release.yml')
  expect(release).toContain('taken "The tag $TAG already exists."')
  expect(release).toContain('gh release create "$TAG" ')
  const runs = [...read('docs/PUBLISHING.md').matchAll(/gh workflow run ([\w-]+)\.yml(?:[^\n]*\\\n)*[^\n]*/g)]
  const order = runs.map(([command, workflow]) => [workflow, command.match(/--ref (\S+)/)[1]])
  expect(order.slice(0, 3)).toEqual([['native-release', 'main'], ['docker-publish', 'vX.Y.Z'], ['publish-proxy', 'vX.Y.Z']])
  // `ci-local docs` writes docs/CI.md. It can have people push the tag first, and then this release refuses it.
  expect(read('docs/CI.md')).not.toContain('git tag ')
})

it('need the tag of a candidate in release/candidate.json, which the desktop release does not compare', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const current = JSON.parse(read('release/candidate.json'))
  const tags = ref => containerTags({
    candidate: current, image: 'ghcr.io/companionintelligence/ci-spatial-companion-webxr', commit, refType: 'tag', ref
  })
  expect(() => tags(current.tag.replace(/\d+$/, n => +n + 1))).toThrow('differs from the selected candidate')
  expect(tags('v' + current.version).version).toBe('v' + current.version)
  expect(read('.github/workflows/native-release.yml')).not.toContain('candidate.json')
  const [, desktop] = read('docs/PUBLISHING.md').match(/^3\. (Dispatch the release[^]*?)^4\. /m)
  expect(desktop).toContain('`tag` in `release/candidate.json`')
})
