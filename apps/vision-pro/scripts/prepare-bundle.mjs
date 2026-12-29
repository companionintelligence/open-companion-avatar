// Generate a disposable Xcode project from the local SDK and verified web assets.
// The hosted release path continues to require its verified origin and report endpoint.
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { verifyAssets } from '../../desktop/scripts/store-payload.mjs'
import { checkRelease } from '../../mobile/scripts/check-release.mjs'
import { assertNoDistSecrets } from '../../../scripts/check-dist-secrets.mjs'
import { writeVisionConfig } from './store-build.mjs'
import { patchProject } from './vision-builder.mjs'

const app = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const read = file => readFileSync(file, 'utf8')
const origin = 'avatar-local://scene/'
const id = 'com.companionintelligence.avatar'
const sdk = realpathSync(join(app, 'node_modules/@webspatial/platform-visionos'))

export function bundlePlan(build, candidate = checkRelease()) {
  if (!/^[1-9]\d{0,8}$/.test(build) || Number(build) < candidate.build) throw Error('Set XR_BUILD_NUMBER for visionOS')
  const { appleVersion, version } = candidate
  return { id, version, appleVersion, build, settings: 'MARKETING_VERSION = ' + appleVersion + '\nCURRENT_PROJECT_VERSION = ' + build + '\n' }
}

export function adaptWindow(source) {
  const fileAccess = /        myConfig\.preferences\.setValue\(true, forKey: "allowFileAccessFromFileURLs"\)[\s\S]*?\n        }\n/
  if (!fileAccess.test(source) || !source.includes('controller.webview!.isInspectable = true')) {
    throw Error('Review WebSpatial file access and inspector settings')
  }
  return source.replace(fileAccess, `        if myConfig.urlSchemeHandler(forURLScheme: "avatar-local") == nil {
            myConfig.setURLSchemeHandler(SceneAssets(), forURLScheme: "avatar-local")
        }
`).replace('controller.webview!.isInspectable = true', 'controller.webview!.isInspectable = false') +
    '\n' + read(join(app, 'scripts/SceneAssets.swift'))
}

export function verifyBundle(dist) {
  if (!/<html\b[^>]*\bclass=["'][^"']*\bis-spatial\b/i.test(read(join(dist, 'index.html')))) {
    throw Error('Expected WebSpatial entry point')
  }
  const manifest = JSON.parse(read(join(dist, 'manifest.json')))
  if (!isDeepStrictEqual(manifest, JSON.parse(read(join(app, 'public/manifest.json'))))) {
    throw Error('Spatial manifest differs from candidate')
  }
  assertNoDistSecrets({ dist, envDirs: [app, join(app, '../..')] })
  return verifyAssets(dist, process.env.VITE_XR_SENTRY_DSN)
}

export async function prepareBundle(output, plan) {
  if (existsSync(output)) throw Error('Use a fresh output directory')
  if (require('@webspatial/builder/package.json').version !== '1.1.0' ||
      JSON.parse(read(join(sdk, 'package.json'))).version !== '1.1.0') throw Error('Review WebSpatial SDK changes')
  const { PWAGenerator } = require('@webspatial/builder/dist/lib/pwa')
  const resources = require('@webspatial/builder/dist/lib/resource')
  const { XcodeManager } = require('@webspatial/builder/dist/lib/xcode')
  const dist = join(app, 'dist')
  const previous = process.cwd()
  try {
    process.chdir(app)
    const manifestInfo = await PWAGenerator.generator({ bundleId: plan.id }, false)
    manifestInfo.json.start_url = manifestInfo.json.scope = origin
    mkdirSync(output, { mode: 0o700 })
    process.chdir(output)
    mkdirSync('node_modules')
    resources.ResourceManager.setupTempPath('visionos')
    const staged = resolve(resources.PROJECT_DIRECTORY)
    if (!staged.startsWith(process.cwd() + '/node_modules/')) throw Error('Unexpected SDK staging path')
    cpSync(sdk, staged, { recursive: true, filter: src => !src.endsWith('/static-web') })
    const icon = await resources.ResourceManager.generateIcon(manifestInfo)
    await XcodeManager.parseProject({ manifestInfo, icon, version: String(plan.build), buildType: 'app-store-connect' })
    const project = join(output, 'project')
    renameSync(staged, project)
    const native = join(project, 'web-spatial')
    const manager = join(native, 'manager/WKWebViewManager.swift')
    writeFileSync(manager, adaptWindow(read(manager)))
    const swift = join(native, 'manifest.swift')
    const source = read(swift)
    const scheme = 'urlType == "http" || urlType == "https"'
    if (!source.includes(scheme) || source.split(origin).length !== 3) throw Error('Review WebSpatial manifest generation')
    writeFileSync(swift, source.replace(scheme, scheme + ' || urlType == "avatar-local"')
      .replace(/private var version: String = "[^"]+"/, 'private var version: String = "' + plan.version + '"'))
    patchProject(project)
    const assets = join(native, 'static-web')
    cpSync(dist, assets, { recursive: true })
    cpSync(join(sdk, 'LICENSE'), join(assets, 'licenses/WebSpatial-LICENSE.txt'))
    console.log('Verified spatial bundle', verifyBundle(assets))
    writeVisionConfig(output, plan)
  } finally {
    process.chdir(previous)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = resolve(process.argv[2] || '.')
  if (existsSync(output) || !existsSync(dirname(output))) throw Error('Supply a new private output directory')
  const plan = bundlePlan(process.env.XR_BUILD_NUMBER)
  const options = { cwd: app, stdio: 'inherit', env: { ...process.env, XR_ENV: 'avp', VITE_XR_PACKAGE: 'vision', VITE_MEMORY_HISTORY_ENABLED: 'false' } }
  execFileSync('pnpm', ['build', '--mode', 'bundled'], options)
  execFileSync(process.execPath, ['../../scripts/third-party-notices.mjs', '--parts', 'vision,assets',
    '--app-version', plan.appleVersion, '--out', 'dist/licenses'], options)
  await prepareBundle(output, plan)
}
