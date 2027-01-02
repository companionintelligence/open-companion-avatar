/** The meshes and textures of the realistic people, in one file that a host app and the page inside it both import. */
import { readFile } from 'node:fs/promises'

export const sharedFile = '/assets/creator-data.js'
const names = { 'skins/maps.json': 'maps', 'anatomy.json': 'anatomy', 'expressions/face.json': 'face' }
export const sharedNames = Object.values(names)

/** The export that stands in for an import of one of the data files, or undefined. */
export function sharedName(source) {
  return Object.entries(names).find(([file]) => source.endsWith('/real/' + file))?.[1]
}

export async function sharedData() {
  const parts = await Promise.all(
    Object.entries(names).map(async ([file, name]) => {
      const json = await readFile(new URL('../real/' + file, import.meta.url), 'utf8')
      return `export const ${name} = ${JSON.stringify(JSON.parse(json))}\n`
    })
  )
  return parts.join('')
}

/** For esbuild. */
export const sharedPlugin = {
  name: 'shared-data',
  setup(build) {
    build.onResolve({ filter: /\.json$/ }, ({ path }) => {
      const name = sharedName(path)
      return name && { path: name, namespace: 'shared-data' }
    })
    build.onLoad({ filter: /.*/, namespace: 'shared-data' }, ({ path }) => ({
      contents: `export { ${path} as default } from '${sharedFile}'`
    }))
    build.onResolve({ filter: /^\/assets\/creator-data\.js$/ }, ({ path }) => ({ path, external: true }))
  }
}
