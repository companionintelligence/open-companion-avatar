// Keep the downloadable engine dependency-free. The editor owns the physics,
// while the portable player supplies its own glTF and renderer adapters.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { transform } from 'esbuild'
import { format } from 'prettier'

const source = new URL('../../packages/creator/src/strandChain.ts', import.meta.url)
const target = new URL('../../packages/core/studio-assets/CompanionClothPortable.mjs', import.meta.url)
const begin = '// Generated from creator/src/strandChain.ts by scripts/portable-cloth/sync-strands.mjs'
const end = '// End generated strand simulation'
export async function syncStrands(check = true) {
  const original = await readFile(target, 'utf8')
  if (
    original.split(begin).length !== 2 ||
    original.split(end).length !== 2 ||
    original.indexOf(end) < original.indexOf(begin)
  )
    throw Error('Missing or ambiguous strand simulation markers.')
  const { code } = await transform(await readFile(source, 'utf8'), { loader: 'ts', target: 'es2022' })
  if (!code.startsWith('export function strandChain(')) throw Error('Expected a stand-alone strand solver.')
  const plain = await format(code.slice('export '.length), {
    parser: 'babel',
    singleQuote: true,
    semi: false,
    printWidth: 120,
    trailingComma: 'none'
  })
  const updated =
    original.slice(0, original.indexOf(begin)) + begin + '\n' + plain + original.slice(original.indexOf(end))
  if (check) {
    if (original !== updated)
      throw Error('Run node scripts/portable-cloth/sync-strands.mjs to refresh the strand simulation.')
  } else if (updated !== original) await writeFile(target, updated)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await syncStrands(process.argv.includes('--check'))
