import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const repo = new URL('../', import.meta.url)
const packages = ['apps/', 'packages/'].flatMap((group) =>
  readdirSync(new URL(group, repo)).map((name) => `${group}${name}/`)
)

// On Windows pnpm hands a script to cmd.exe, which takes `NAME=value command` for the name of a program.
it('sets no variable in front of a command, except in the scripts for Apple Vision Pro, which need a Mac', () => {
  const found = ['', ...packages].flatMap((folder) => {
    const file = new URL(`${folder}package.json`, repo)
    const { scripts = {} } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    return Object.keys(scripts).filter((name) => /(?:^|&&|\|\|)\s*\w+=/.test(scripts[name])).map((name) => folder + name)
  })
  expect(found).toEqual(['apps/vision-pro/dev:avp', 'apps/vision-pro/dev:avp:host'])
})
