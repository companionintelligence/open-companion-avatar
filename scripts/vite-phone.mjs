/** What a phone build leaves out while Vite bundles it. apps/mobile/scripts/trim-phone.mjs takes care of the finished files. */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import { sharedData, sharedFile, sharedName, sharedNames } from '../packages/creator/demo/sharedData.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const posix = (path) => path.split('\\').join('/')

/** The room replay imports models that the app also has in /assets. */
export const packed = {
  'packages/harbour/assets/Female_Adult_09.hd.glb': 'assets/avatars/rocketbox/Female_Adult_09.hd.glb',
  'packages/harbour/assets/rocketbox-anims-female.glb': 'assets/animations/rocketbox/rocketbox-anims-female.glb',
  'packages/harbour/assets/handcraft-grips.glb': 'assets/animations/handcraft-grips.glb'
}

export function phoneBuild(on = process.env.VITE_MOBILE_STORE_BUILD === 'true') {
  let library
  const used = new Set()
  return {
    name: 'ci-avatar-phone-build',
    enforce: 'pre',
    apply: (_, { command }) => on && command === 'build',
    async buildStart() {
      // Given a file of its own, so that a worker can import it as well.
      const found = await this.resolve('@mlc-ai/web-llm', join(root, 'packages/core/src/services/llm/webllmWorker.ts'))
      if (!found) throw new Error('No @mlc-ai/web-llm')
      library = this.emitFile({ type: 'chunk', id: found.id, name: 'web-llm', preserveSignature: 'strict' })
      // The Workshop page imports it too, by this name.
      this.emitFile({ type: 'asset', fileName: sharedFile.slice(1), source: await sharedData() })
    },
    async resolveId(source, importer) {
      // The emulated headset and its rooms: a phone's web view has no WebXR, and a build never starts it.
      if (source === './emulate.js' && posix(importer ?? '').includes('/@pmndrs/xr/')) {
        used.add('emulator')
        return '\0no-headset-emulator'
      }
      if (source === sharedFile) return { id: source, external: 'absolute' }
      const shared = sharedName(source)
      if (shared) {
        used.add(shared)
        return '\0creator-data:' + shared
      }
      if (source === './webllmWorker' || source === '../llm/webllmWorker') {
        used.add('web-llm')
        return join(root, 'packages/core/src/services/llm/webllmWorker.phone.ts')
      }
    },
    load(id) {
      if (id === '\0no-headset-emulator') return "export function emulate() { throw new Error('No emulated headset here') }"
      if (id.startsWith('\0creator-data:')) return `export { ${id.slice(14)} as default } from '${sharedFile}'`
      const [file, query] = posix(id).split('?')
      const own = query === 'url' && Object.keys(packed).find((path) => file.endsWith('/' + path))
      if (!own) return
      if (!existsSync(join(root, packed[own])) || !readFileSync(join(root, own)).equals(readFileSync(join(root, packed[own]))))
        throw new Error(own + ' is no longer the same file as ' + packed[own])
      used.add(own)
      return 'export default ' + JSON.stringify('/' + packed[own])
    },
    transform(code, id) {
      if (!posix(id).endsWith('/services/llm/webllmWorker.phone.ts')) return
      return code.replace('__WEB_LLM_FILE__ }', `import.meta.ROLLUP_FILE_URL_${library} }`)
    },
    buildEnd(error) {
      if (error) return
      // A library that moved a file would quietly bring the copy back.
      const missing = ['emulator', 'web-llm', ...sharedNames, ...Object.keys(packed)].filter((name) => !used.has(name))
      if (missing.length) throw new Error('The phone build no longer finds what it leaves out: ' + missing.join(', '))
    }
  }
}
