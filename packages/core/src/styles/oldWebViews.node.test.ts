import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const TOKENS = 'packages/core/src/styles/globals.css'
const NEW_COLOURS = /\b(?:oklch|oklab|color-mix|light-dark)\(|\b(?:rgb|hsl)a?\(\s*from\b/

const read = (file: string) => readFileSync(ROOT + file, 'utf8').replace(/\/\*[^]*?\*\//g, '')
const css = read(TOKENS)
const others = new Map(
  ['packages/core/src/', 'apps/web/src/', 'apps/vision-pro/src/'].flatMap((folder) =>
    readdirSync(ROOT + folder, { recursive: true, encoding: 'utf8' })
      .map((file) => folder + file.replaceAll('\\', '/'))
      .filter((file) => /\.(tsx?|css)$/.test(file) && !/\.test\./.test(file) && file !== TOKENS)
      .map((file) => [file, read(file)] as const)
  )
)

const declarations = (text: string) =>
  new Map([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]))

const dark = declarations(css.match(/\n\.dark \{([^]*?)\n\}/)![1])
const mixed = declarations(css.match(/\n:root \{((?:\s*--[\w-]+: color-mix\([^\n]*;)+)\s*\}/)?.[1] ?? '')
const plain = declarations(css.match(/@supports not \(color: color-mix\([^{]*\{\s*:root \{([^}]*)\}/)?.[1] ?? '')

type Colour = [red: number, green: number, blue: number, alpha: number]

/** What a current browser makes of a colour of these two lists or of the dark theme. */
function colour(value: string): Colour {
  const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  if (name) return colour(mixed.get(name) ?? dark.get(name)!)
  const hex = /^#(..)(..)(..)$/.exec(value)
  if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16), 1]
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value)
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])]
  const mix = /^color-mix\(in srgb, (var\([^)]+\)) (\d+)%, (.+)\)$/.exec(value)
  if (!mix) throw new Error(`Not a colour that this test can work out: ${value}`)
  const share = Number(mix[2]) / 100
  const first = colour(mix[1])
  if (mix[3] === 'transparent') return [first[0], first[1], first[2], first[3] * share]
  const second = colour(mix[3])
  const part = (at: 0 | 1 | 2) => first[at] * share + second[at] * (1 - share)
  return [part(0), part(1), part(2), 1]
}

// The app runs from Chrome and Android System WebView 93 on. These ways to write a colour came with 111 and later.
describe('Colours in a web view from before 111', () => {
  it('are there for every panel: a newer way to write one is only in the list of mixed colours', () => {
    expect(others.size).toBeGreaterThan(100)
    expect([...others].filter(([, text]) => NEW_COLOURS.test(text)).map(([file]) => file)).toEqual([])

    const lines = css.split('\n').filter((line) => NEW_COLOURS.test(line) && !line.startsWith('@supports not '))
    expect(lines.map((line) => line.trim())).toEqual([...mixed].map(([name, value]) => `${name}: ${value};`))
  })

  it('are the same as in a newer one', () => {
    expect([...plain.keys()]).toEqual([...mixed.keys()])
    expect(mixed.size).toBeGreaterThan(0)
    for (const [name, value] of mixed) {
      const [now, before] = [colour(value), colour(plain.get(name)!)]
      now.forEach((part, at) => expect(Math.abs(part - before[at]), name).toBeLessThanOrEqual(at < 3 ? 1 : 0.001))
    }
  })
})
