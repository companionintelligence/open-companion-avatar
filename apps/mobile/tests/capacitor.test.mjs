import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => readFile(path.join(here, file), 'utf8');

test('every part of the phone apps has the same Capacitor, without the holes that 8.7 closed', async () => {
  // GHSA-2wpp-cw6c-mj9q and GHSA-jjx3-p5hf-mvvc were closed in 8.6.3, and GHSA-7h4g-wwcm-g79w in 8.7.0.
  const { dependencies, devDependencies } = JSON.parse(await read('../package.json'));
  const version = dependencies['@capacitor/core'];
  const [major, minor] = version.split('.').map(Number);
  assert.ok(major === 8 && minor >= 7, `Capacitor ${version} is older than 8.7`);
  const parts = { ...dependencies, ...devDependencies };
  for (const name of ['android', 'ios', 'cli']) assert.equal(parts[`@capacitor/${name}`], version, name);

  // Gradle and Xcode find it by these paths and versions, which `cap sync` writes.
  const gradle = await read('../android/capacitor.settings.gradle');
  const swift = await read('../ios/App/CapApp-SPM/Package.swift');
  const resolved = await read('../ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved');
  assert.match(gradle, new RegExp(`@capacitor\\+android@${version}_@capacitor\\+core@${version}/`));
  assert.match(swift, new RegExp(`capacitor-swift-pm\\.git", exact: "${version}"`));
  assert.ok(resolved.includes(`"version" : "${version}"`), `Package.resolved is not for ${version}`);
  for (const file of [gradle, swift]) {
    const cores = [...file.matchAll(/@capacitor\+core@([\d.]+)/g)].map((match) => match[1]);
    assert.deepEqual(new Set(cores), new Set([version]));
  }

  // The web code and the plugins talk to the app through the same copy.
  const lock = await read('../../../pnpm-lock.yaml');
  const cores = [...lock.matchAll(/^ {2}'@capacitor\/core@([^']+)':/gm)].map((match) => match[1]);
  assert.deepEqual(new Set(cores), new Set([version]));
});
