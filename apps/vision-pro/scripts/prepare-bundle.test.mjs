import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { adaptWindow, bundlePlan, verifyBundle } from './prepare-bundle.mjs'

test('the spatial bundle has its own build number and the shared distribution identity', () => {
  const release = { version: '1.3.0', appleVersion: '1.3', build: 504006 }
  const plan = bundlePlan('504008', release)
  assert.equal(plan.id, 'com.companionintelligence.avatar')
  assert.equal(plan.settings, 'MARKETING_VERSION = 1.3\nCURRENT_PROJECT_VERSION = 504008\n')
  for (const build of [undefined, '', '0504008', 504005, '5.0', '504008\nOTHER = YES']) {
    assert.throws(() => bundlePlan(build, release))
  }
  assert.equal(release.build, 504006)
})

test('the signed window serves only packaged resources, without file access or an inspector', () => {
  const template = readFileSync(new URL('../node_modules/@webspatial/platform-visionos/web-spatial/manager/WKWebViewManager.swift', import.meta.url), 'utf8')
  const window = adaptWindow(template)
  assert.doesNotMatch(window, /allowFileAccessFromFileURLs|forURLScheme: "file"|isInspectable = true/)
  assert.match(window, /setURLSchemeHandler\(SceneAssets\(\), forURLScheme: "avatar-local"\)/)
  assert.match(window, /url.host == "scene"/)
  assert.match(window, /resolvingSymlinksInPath\(\)/)
  assert.match(window, /file.path.hasPrefix\(root.path \+ "\/"\)/)
  assert.throws(() => adaptWindow(window), /Review WebSpatial/)
})

test('the bundle rejects a regular website, mismatched manifest and missing assets', t => {
  const dist = mkdtempSync(join(tmpdir(), 'vision-bundle-'))
  t.after(() => rmSync(dist, { recursive: true, force: true }))
  writeFileSync(join(dist, 'index.html'), '<html class="dark">')
  assert.throws(() => verifyBundle(dist), /entry point/)
  writeFileSync(join(dist, 'index.html'), '<html class="is-spatial dark">')
  writeFileSync(join(dist, 'manifest.json'), '{}')
  assert.throws(() => verifyBundle(dist), /manifest/)
  writeFileSync(join(dist, 'manifest.json'), readFileSync(new URL('../public/manifest.json', import.meta.url)))
  assert.throws(() => verifyBundle(dist), /Missing native asset/)
})
