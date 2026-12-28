import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// The web image is built by hand, so a pattern that hides a scene from it is noticed only when somebody
// next publishes. `**/artifacts`, meant for build output, hid all of assets/environments/artifacts.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const rules = readFileSync(path.join(root, '.dockerignore'), 'utf8')
  .split('\n')
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => {
    const pattern = line
      .replace(/^!/, '')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/|\*/g, (star) => (star === '*' ? '[^/]*' : '(?:.*/)?'))

    return { keep: line.startsWith('!'), matches: new RegExp(`^${pattern}(?:/|$)`) }
  })

// As Docker reads the file: the last pattern that matches decides.
const ignored = (file) => rules.reduce((now, { keep, matches }) => (matches.test(file) ? !keep : now), false)

it('sends every packaged scene to the Docker build', () => {
  const scenes = readdirSync(path.join(root, 'assets/environments'), { recursive: true })
    .map((file) => `assets/environments/${file.split(path.sep).join('/')}`)
    .filter((file) => file.endsWith('.glb'))

  expect(scenes.length).toBeGreaterThan(20)
  expect(scenes.filter(ignored)).toEqual([])
  // The pattern still does its own job.
  expect(ignored('apps/web/artifacts/run.json')).toBe(true)
})
