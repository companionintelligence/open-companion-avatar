import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { verifyIdentity, verifyPrivacy } from './store-build.mjs'
import { bundlePlan } from './prepare-bundle.mjs'

const [bundle, config] = process.argv.slice(2)
const version = readFileSync(config, 'utf8').match(/^CURRENT_PROJECT_VERSION = (\d+)$/m)?.[1]
const expected = bundlePlan(version)
const plist = path => JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path]))
const info = plist(join(bundle, 'Info.plist'))
verifyIdentity(info, expected)
verifyPrivacy(info)
if (!info.NSWorldSensingUsageDescription || info.ITSAppUsesNonExemptEncryption !== false ||
    !isDeepStrictEqual(info.UIDeviceFamily, [7])) throw Error('Unexpected visionOS device or privacy settings')
const privacy = plist(join(bundle, 'PrivacyInfo.xcprivacy'))
if (privacy.NSPrivacyTracking || !privacy.NSPrivacyAccessedAPITypes.some(entry =>
    entry.NSPrivacyAccessedAPIType === 'NSPrivacyAccessedAPICategorySystemBootTime' &&
    ['35F9.1', '8FFB.1'].every(code => entry.NSPrivacyAccessedAPITypeReasons.includes(code)))) {
  throw Error('Check the visionOS audio timing and privacy manifest')
}
const before = join(dirname(config), 'project/web-spatial/static-web')
const after = join(bundle, 'static-web')
const files = path => readdirSync(path, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name).slice(path.length + 1))
  .sort()
const staged = files(before)
if (!staged.length || !isDeepStrictEqual(staged, files(after))) throw Error('Packaged files differ from staging')
for (const path of staged) {
  if (!readFileSync(join(before, path)).equals(readFileSync(join(after, path)))) throw Error('Changed in export: ' + path)
}
console.log('Verified local visionOS export', expected.appleVersion, expected.build, staged.length, 'bundled files')
